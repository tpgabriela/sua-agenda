const mysql = require('mysql2/promise');
const bcrypt = require('bcryptjs');

async function criar() {
    const [email, senha] = process.argv.slice(2);
    if (!email || !senha) {
        console.log('Uso: node criar-usuario.js email senha');
        return;
    }

  const db = await mysql.createConnection({
  host: process.env.DB_HOST || '127.0.0.1',
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || 'gtp2891',
  database: process.env.DB_NAME || 'agenda_digital',
  port: Number(process.env.DB_PORT) || 3306,
  ssl: process.env.DB_HOST
    ? { minVersion: 'TLSv1.2', rejectUnauthorized: true }
    : undefined
});
    const hash = await bcrypt.hash(senha, 10);
    await db.query('INSERT INTO usuarios (email, senha_hash) VALUES (?, ?)', [email, hash]);
    console.log('Usuário criado:', email);
    await db.end();
}
criar();