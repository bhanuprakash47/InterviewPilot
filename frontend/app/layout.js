import "./globals.css";

export const metadata = {
  title: "InterviewPilot — Practice with confidence",
  description:
    "Practice role-specific mock interviews and get thoughtful feedback with InterviewPilot.",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
