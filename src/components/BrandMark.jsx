import React from 'react';
import { Box } from '@mui/material';

/**
 * Shared Fabric Management square app icon mark.
 * Uses the production PNG generated for Android/PWA branding with SVG fallback.
 */
export default function BrandMark({ size = 36, radius = '11px', shadow = true, sx = {} }) {
  return (
    <Box
      component="img"
      src="/icon-192.png?v=2"
      alt="Fabric Management"
      width={size}
      height={size}
      sx={{
        width: size,
        height: size,
        borderRadius: radius,
        objectFit: 'cover',
        display: 'block',
        flexShrink: 0,
        boxShadow: shadow ? '0 3px 12px rgba(52, 72, 181, 0.28)' : 'none',
        ...sx,
      }}
    />
  );
}
