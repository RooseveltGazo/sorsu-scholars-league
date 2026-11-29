import "./globals.css";

export const metadata = {
  title: "Scholars' League | SorSU Bulan Campus",
  description: "Scholar profiling and management system",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body suppressHydrationWarning>{children}</body>
    </html>
  );
}