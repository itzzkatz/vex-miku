import "./vex-web.css";

export const metadata = {
  title: "Vex: Miku watches your Valorant game",
  description: "A browser companion where Hatsune Miku reacts to your kill feed, minimap, HUD and voice while you play Valorant.",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
