"use client";
export default function ErrorPage() {
  return (
    <main className="auth">
      <h1>Unable to load this page</h1>
      <p role="alert">Please reload or sign in again.</p>
      <button onClick={() => location.reload()}>Reload</button>
    </main>
  );
}
