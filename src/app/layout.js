import "./globals.css";

export const metadata = {
  title: "Hermes Pro CMC Agent",
  description: "A lite, open-source slice of Hermes Pro: a CoinMarketCap-powered paper-trading agent. Paper only.",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
