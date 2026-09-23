import Link from "next/link";

export default function HomePage() {
  return (
    <main
      style={{
        height: "100vh",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: "1.5rem",
      }}
    >
      <h1>Lingo</h1>
      <Link
        href="/call"
        style={{
          padding: "0.75rem 1.5rem",
          borderRadius: "999px",
          background: "var(--accent)",
          color: "#121212",
          fontWeight: 600,
          textDecoration: "none",
        }}
      >
        Join call
      </Link>
    </main>
  );
}
