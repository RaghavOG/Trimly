import type { Metadata } from 'next'
import { Inter } from 'next/font/google'
import './globals.css'
import { ThemeProvider } from '@/components/providers/ThemeProvider'

const inter = Inter({ subsets: ['latin'], variable: '--font-inter' })

export const metadata: Metadata = {
  title: 'Trimly — Smart URL Shortener',
  description:
    'Trimly is a scalable URL shortener with analytics, custom aliases, and powerful link management.',
  keywords: ['url shortener', 'link management', 'analytics', 'trimly'],
  openGraph: {
    title: 'Trimly — Smart URL Shortener',
    description: 'Shorten, manage, and analyze your links with Trimly.',
    type: 'website',
  },
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="en" className="dark" suppressHydrationWarning>
      <body className={`${inter.variable} font-sans antialiased`}>
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  )
}
