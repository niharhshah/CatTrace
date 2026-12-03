import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Cat Telemetry',
    short_name: 'CatApp',
    description: 'Feline health, weight, diet, and lab telemetry tracker',
    start_url: '/',
    display: 'standalone',
    background_color: '#fafafa',
    theme_color: '#18181b',
  };
}
