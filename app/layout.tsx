import localFont from 'next/font/local';
import './globals.css';

// FitFlex Design System face, weights 400 to 800. The files are bundled (app/fonts) so the build needs
// no network: fetching them from Google Fonts at build time failed about one build in five.
const jakarta = localFont({
  src: [
    { path: './fonts/PlusJakartaSans-400.woff2', weight: '400', style: 'normal' },
    { path: './fonts/PlusJakartaSans-500.woff2', weight: '500', style: 'normal' },
    { path: './fonts/PlusJakartaSans-600.woff2', weight: '600', style: 'normal' },
    { path: './fonts/PlusJakartaSans-700.woff2', weight: '700', style: 'normal' },
    { path: './fonts/PlusJakartaSans-800.woff2', weight: '800', style: 'normal' },
  ],
  display: 'swap',
  variable: '--font-jakarta',
});
import { Providers } from './providers';
import { Shell } from '../src/components/Shell';
import { EnvironmentBanner } from '../src/components/environment-banner';

export const metadata = {
  title: 'FitFlex Africa Portal',
  description: 'FitFlex Africa portal for members, gyms, trainers and admins: passes, check-ins and payments.',
  manifest: '/manifest.webmanifest',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'FitFlex Portal',
  },
  icons: {
    icon: [
      { url: '/icon.svg', type: 'image/svg+xml' },
      { url: '/favicon.png', sizes: '32x32', type: 'image/png' },
      { url: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
    ],
    apple: [{ url: '/icons/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
  },
};

export const viewport = {
  themeColor: '#102d24',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={jakarta.variable} suppressHydrationWarning>
      <head>
        {/* Set <html lang> before first paint for returning Swahili users; the
            provider keeps it in step afterwards. Static string, no user input. */}
        <script
          dangerouslySetInnerHTML={{
            __html: "try{var l=localStorage.getItem('locale');if(l==='sw'||l==='en')document.documentElement.lang=l}catch(e){}",
          }}
        />
      </head>
      <body suppressHydrationWarning>
        <Providers>
          <Shell>{children}</Shell>
          <EnvironmentBanner />
        </Providers>
      </body>
    </html>
  );
}
