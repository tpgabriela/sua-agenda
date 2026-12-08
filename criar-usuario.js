const mysql = require('mysql2/promise');
const bcrypt = require('bcryptjs');

async function criar() {
    const [email, senha] = process.argv.slice(2);
    if (!email || !senha) {
        console.log('Uso: node criar-usuario.js email senha');
        return;
    }

    const db = await mysql.createConnection({
        host: 'localhost',
        user: 'root',
        password: 'gtp@2891',
        database: 'agenda_digital'
    });

    const hash = await bcrypt.hash(senha, 10);
    await db.query('INSERT INTO usuarios (email, senha_hash) VALUES (?, ?)', [email, hash]);
    console.log('Usuário criado:', email);
    await db.end();
}
criar();