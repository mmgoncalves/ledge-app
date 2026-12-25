import app from './app';

// Falha na subida em vez de só no primeiro login
if (!process.env.JWT_SECRET) {
  throw new Error('JWT_SECRET environment variable is not set');
}

const PORT = process.env.PORT ?? 3000;

app.listen(PORT, () => {
  console.log(`[server] Running on port ${PORT}`);
});
