export default function Home() {
  return (
    <main style={{ fontFamily: 'Arial, sans-serif', padding: 32, color: '#011E41' }}>
      <h1 style={{ fontWeight: 700 }}>Exam Monitoring API</h1>
      <p>Backend berjalan. Dokumentasi endpoint tersedia di README.md dan docs/API.md.</p>
      <p>
        Cek kesehatan layanan: <code>GET /api/health</code>
      </p>
    </main>
  );
}
