# Secure One-Time Initial Bootstrap ADMIN Script (Local Terminal Only)
#
# USAGE (run manually in your private local PowerShell terminal — NEVER paste
# credentials into chat, source code, or Git):
#
#   powershell -ExecutionPolicy Bypass -File .\scripts\bootstrap-admin.ps1
#
# REQUIREMENTS:
# - Targets ONLY Supabase project bavjqbckftydjpxsemdt (override via -SupabaseUrl).
# - Prompts for SUPABASE_SERVICE_ROLE_KEY securely if not set in your local shell.
# - Prompts for Full Name, Mobile Number (E.164, e.g. +919876543210), and Password
#   (hidden input + confirmation, minimum 8 characters).
# - Verifies NO existing bootstrap ADMIN (created_by IS NULL) and NO existing
#   ADMIN profile before creating anything.
# - Marks Auth user phone_confirm = true (NO OTP / NO SMS sent).
# - Creates exactly one ADMIN profile and a password-free audit_logs record.
# - Deletes the newly created Auth user automatically if profile creation fails.
# - Never prints, logs, or stores the password or service-role key.

[CmdletBinding()]
param(
  [string]$SupabaseUrl = 'https://bavjqbckftydjpxsemdt.supabase.co'
)

$ErrorActionPreference = 'Stop'

function Read-PlainFromSecure([System.Security.SecureString]$Secure) {
  $ptr = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($Secure)
  try {
    return [System.Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)
  } finally {
    [System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
  }
}

$NormalizedUrl = $SupabaseUrl.Trim().TrimEnd('/')
if ($NormalizedUrl -notmatch '^https://[a-z0-9-]+\.supabase\.co$') {
  throw 'SupabaseUrl must be a valid https://<project-ref>.supabase.co URL.'
}

# 1. Read service-role key from local session env OR hidden prompt (never echoed)
$ServiceRoleKey = $env:SUPABASE_SERVICE_ROLE_KEY
if ([string]::IsNullOrWhiteSpace($ServiceRoleKey)) {
  $secureKey = Read-Host -Prompt 'Enter SUPABASE_SERVICE_ROLE_KEY (hidden, local session only)' -AsSecureString
  $ServiceRoleKey = Read-PlainFromSecure $secureKey
  $secureKey.Dispose()
}
if ([string]::IsNullOrWhiteSpace($ServiceRoleKey)) {
  throw 'SUPABASE_SERVICE_ROLE_KEY is required.'
}

$Headers = @{
  'apikey'        = $ServiceRoleKey
  'Authorization' = "Bearer $ServiceRoleKey"
  'Content-Type'  = 'application/json'
}

# 2. Pre-check: refuse if ANY bootstrap Admin (created_by IS NULL) or ADMIN already exists
Write-Host "Checking existing profiles on $NormalizedUrl ..."
$existingBootstrap = Invoke-RestMethod `
  -Uri "$NormalizedUrl/rest/v1/profiles?select=id&created_by=is.null" `
  -Headers $Headers `
  -Method Get

if (@($existingBootstrap).Count -gt 0) {
  throw 'ABORTED: A bootstrap ADMIN profile (created_by IS NULL) already exists. No changes made.'
}

$existingAdmins = Invoke-RestMethod `
  -Uri "$NormalizedUrl/rest/v1/profiles?select=id&role=eq.ADMIN" `
  -Headers $Headers `
  -Method Get

if (@($existingAdmins).Count -gt 0) {
  throw 'ABORTED: An ADMIN profile already exists. Use Admin UI or protected endpoint instead.'
}

# 3. Collect initial Admin details interactively
$FullName = (Read-Host -Prompt 'Initial Admin Full Name').Trim()
if ($FullName.Length -lt 2 -or $FullName.Length -gt 120) {
  throw 'Full Name must be between 2 and 120 characters.'
}

$RawMobile = (Read-Host -Prompt 'Initial Admin Mobile Number (E.164, e.g. +919876543210)').Trim()
$MobileNumber = $RawMobile -replace '[\s\-()]', ''
if ($MobileNumber -notmatch '^\+[1-9][0-9]{7,14}$') {
  throw 'Mobile number must be in canonical E.164 format (e.g. +919876543210).'
}

$securePw1 = Read-Host -Prompt 'Initial Admin Password (min 8 chars, hidden)' -AsSecureString
$securePw2 = Read-Host -Prompt 'Confirm Initial Admin Password (hidden)' -AsSecureString
$Password1 = Read-PlainFromSecure $securePw1
$Password2 = Read-PlainFromSecure $securePw2
$securePw1.Dispose()
$securePw2.Dispose()

if ($Password1.Length -lt 8) {
  throw 'Password must be at least 8 characters.'
}
if ($Password1 -cne $Password2) {
  throw 'Passwords do not match. Aborted.'
}
$Password2 = $null

Write-Host ''
Write-Host 'Ready to create the single bootstrap ADMIN account:'
Write-Host "  Project URL : $NormalizedUrl"
Write-Host "  Full Name   : $FullName"
Write-Host "  Mobile      : $MobileNumber"
Write-Host '  Role        : ADMIN (created_by = NULL, phone_confirm = true, NO OTP)'
$confirm = Read-Host -Prompt 'Type YES to proceed'
if ($confirm -cne 'YES') {
  throw 'Cancelled by user. No changes made.'
}

# 4. Create Supabase Auth user (phone_confirm = true, no SMS/OTP)
$createdUserId = $null
try {
  $authBody = @{
    phone         = $MobileNumber
    password      = $Password1
    phone_confirm = $true
    user_metadata = @{ full_name = $FullName }
  } | ConvertTo-Json -Depth 3

  $authResponse = Invoke-RestMethod `
    -Uri "$NormalizedUrl/auth/v1/admin/users" `
    -Headers $Headers `
    -Method Post `
    -Body $authBody

  $createdUserId = $authResponse.id
  if ([string]::IsNullOrWhiteSpace($createdUserId)) {
    throw 'Auth Admin API returned no user ID.'
  }
} finally {
  $Password1 = $null
  $authBody = $null
}

# 5. Insert single bootstrap ADMIN profile (rollback Auth user on failure!)
try {
  $profileHeaders = @{}
  foreach ($k in $Headers.Keys) { $profileHeaders[$k] = $Headers[$k] }
  $profileHeaders['Prefer'] = 'return=representation'

  $profileBody = @{
    id            = $createdUserId
    mobile_number = $MobileNumber
    full_name     = $FullName
    role          = 'ADMIN'
    is_active     = $true
    created_by    = $null
  } | ConvertTo-Json -Depth 3

  $profileRows = Invoke-RestMethod `
    -Uri "$NormalizedUrl/rest/v1/profiles" `
    -Headers $profileHeaders `
    -Method Post `
    -Body $profileBody

  $createdProfile = @($profileRows)[0]
  if (-not $createdProfile -or $createdProfile.id -ne $createdUserId) {
    throw 'Profile insert did not return the created row.'
  }
} catch {
  Write-Warning 'Profile creation failed — rolling back newly created Auth user...'
  try {
    Invoke-RestMethod `
      -Uri "$NormalizedUrl/auth/v1/admin/users/$createdUserId" `
      -Headers $Headers `
      -Method Delete | Out-Null
    Write-Warning 'Auth user rolled back cleanly.'
  } catch {
    Write-Warning "MANUAL CLEANUP REQUIRED: delete Auth user ID $createdUserId in Supabase Dashboard."
  }
  throw
}

# 6. Insert password-free immutable bootstrap audit_logs entry
$auditBody = @{
  entity_type = 'profiles'
  entity_id   = $createdUserId
  action      = 'CREATE'
  old_value   = $null
  new_value   = @{
    id            = $createdUserId
    full_name     = $FullName
    mobile_number = $MobileNumber
    role          = 'ADMIN'
    is_active     = $true
    created_by    = $null
    bootstrap     = $true
  }
  reason      = 'Initial bootstrap ADMIN created locally'
  user_id     = $null
} | ConvertTo-Json -Depth 4

$auditInserted = $false
try {
  Invoke-RestMethod `
    -Uri "$NormalizedUrl/rest/v1/audit_logs" `
    -Headers $Headers `
    -Method Post `
    -Body $auditBody | Out-Null
  $auditInserted = $true
} catch {
  Write-Warning "ADMIN profile $createdUserId was created, but audit_logs insert failed: $($_.Exception.Message)"
} finally {
  $ServiceRoleKey = $null
  $Headers = $null
  Remove-Item Env:SUPABASE_SERVICE_ROLE_KEY -ErrorAction SilentlyContinue
}

Write-Host ''
Write-Host 'SUCCESS: Initial bootstrap ADMIN created.'
Write-Host "  Profile ID    : $createdUserId"
Write-Host "  Full Name     : $FullName"
Write-Host "  Mobile Number : $MobileNumber"
Write-Host '  Role          : ADMIN'
Write-Host '  Active        : true'
Write-Host "  Audit Logged  : $auditInserted"
Write-Host 'Close this terminal window now.'
