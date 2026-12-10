import localFont from 'next/font/local';
import './globals.css';

const googleSans = localFont({
  src: './fonts/GoogleSans.ttf',
  weight: '100 900',
  variable: '--font-google-sans',
  display: 'swap',
});

const unbounded = localFont({
  src: './fonts/Unbounded.ttf',
  weight: '200 900',
  variable: '--font-unbounded',
  display: 'swap',
});

export const metadata = {
  title: 'История под диктовку',
  description: 'Конспект для записи от руки с регулируемым темпом и журналом прогресса.',
};

export default function RootLayout({ children }) {
  return (
    <html lang="ru" className={googleSans.variable + ' ' + unbounded.variable}>
      <body>{children}</body>
    </html>
  );
}
