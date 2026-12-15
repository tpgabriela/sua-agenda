const express = require('express');
const session = require('express-session');
const mysql = require('mysql2/promise');
const bcrypt = require('bcryptjs');
const multer = require('multer');
const path = require('path');
const fs = require('fs');

const app = express();

// Fotos dos pacientes
const guardarFoto = multer.diskStorage({
    destination: 'public/fotos',
    filename: function (req, file, cb) {
        cb(null, Date.now() + path.extname(file.originalname));
    }
});
const upload = multer({
    storage: guardarFoto,
    limits: { fileSize: 10 * 1024 * 1024 },
    fileFilter: function (req, file, cb) {
        if (file.mimetype.startsWith('image/')) {
            cb(null, true);
        } else {
            cb(new Error('tipo-invalido'));
        }
    }
});

// Banco de dados (coloque o SEU usuário e a SUA senha do MySQL)
const db = mysql.createPool({
  host: process.env.DB_HOST || '127.0.0.1',
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || 'gtp@2891',
  database: process.env.DB_NAME || 'agenda_digital',
  port: Number(process.env.DB_PORT) || 3306,
  dateStrings: true,
  ssl: process.env.DB_HOST
    ? { minVersion: 'TLSv1.2', rejectUnauthorized: true }
    : undefined
});

const LIMITE_POR_HORARIO = 10;
const NOMES_DIAS = ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];

app.use(express.json());
app.use(session({
    secret: 'troque-por-uma-frase-longa-e-secreta',
    resave: false,
    saveUninitialized: false,
    cookie: { httpOnly: true, maxAge: 1000 * 60 * 60 * 8 }
}));

// Páginas liberadas sem login. O resto exige estar logado.
const livres = ['/', '/index.html', '/index.css', '/login'];

app.use((req, res, next) => {
    if (req.session.usuarioId || livres.includes(req.path) || req.path.startsWith('/fontes/')) {
        return next();
    }
    res.redirect('/');
});


// ===== Funções de ajuda para datas =====

function paraData(texto) {
    const partes = texto.split('-').map(Number);
    return new Date(Date.UTC(partes[0], partes[1] - 1, partes[2]));
}

function paraTexto(data) {
    return data.toISOString().slice(0, 10);
}

function somarDias(data, dias) {
    const nova = new Date(data.getTime());
    nova.setUTCDate(nova.getUTCDate() + dias);
    return nova;
}

function segundaDaSemana(data) {
    const dia = data.getUTCDay();
    return somarDias(data, dia === 0 ? -6 : 1 - dia);
}

function diaDaSemana(texto) {
    const dia = paraData(texto).getUTCDay();
    return dia === 0 ? 7 : dia;
}

function dataValida(texto) {
    return typeof texto === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(texto) && !isNaN(paraData(texto).getTime());
}

function horaValida(texto) {
    return typeof texto === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(texto);
}


// ===== Login e logout =====

app.post('/login', async (req, res) => {
    const { email, senha } = req.body;
    try {
        const [linhas] = await db.query(
            'SELECT id, senha_hash FROM usuarios WHERE email = ?', [email]
        );
        const usuario = linhas[0];
        const ok = usuario && await bcrypt.compare(senha, usuario.senha_hash);

        if (!ok) return res.status(401).json({ erro: 'E-mail ou senha incorretos.' });

        req.session.usuarioId = usuario.id;
        res.json({ ok: true });
    } catch (e) {
        console.log(e);
        res.status(500).json({ erro: 'Erro no servidor.' });
    }
});

app.post('/logout', (req, res) => {
    req.session.destroy(() => res.json({ ok: true }));
});


// ===== Pacientes =====

// cadastrar
app.post('/pacientes', upload.single('foto'), async (req, res) => {
    const { nome, endereco, telefone, lista_espera } = req.body;
    const foto = req.file ? req.file.filename : null;
    const espera = lista_espera === 'sim' ? 1 : 0;

    try {
        await db.query(
            'INSERT INTO pacientes (nome, endereco, telefone, foto, lista_espera) VALUES (?, ?, ?, ?, ?)',
            [nome, endereco, telefone, foto, espera]
        );
        res.json({ ok: true });
    } catch (e) {
        console.log(e);
        res.status(500).json({ erro: 'Não foi possível salvar.' });
    }
});

// listar
app.get('/pacientes', async (req, res) => {
    const [pacientes] = await db.query('SELECT * FROM pacientes ORDER BY nome');
    res.json(pacientes);
});

// colocar ou tirar da lista de espera
app.post('/pacientes/:id/espera', async (req, res) => {
    await db.query('UPDATE pacientes SET lista_espera = NOT lista_espera WHERE id = ?', [req.params.id]);
    res.json({ ok: true });
});

// editar
app.post('/pacientes/:id', upload.single('foto'), async (req, res) => {
    const { nome, endereco, telefone, lista_espera } = req.body;
    const espera = lista_espera === 'sim' ? 1 : 0;

    try {
        if (req.file) {
            await db.query(
                'UPDATE pacientes SET nome = ?, endereco = ?, telefone = ?, lista_espera = ?, foto = ? WHERE id = ?',
                [nome, endereco, telefone, espera, req.file.filename, req.params.id]
            );
        } else {
            await db.query(
                'UPDATE pacientes SET nome = ?, endereco = ?, telefone = ?, lista_espera = ? WHERE id = ?',
                [nome, endereco, telefone, espera, req.params.id]
            );
        }
        res.json({ ok: true });
    } catch (e) {
        console.log(e);
        res.status(500).json({ erro: 'Não foi possível salvar.' });
    }
});
// excluir paciente (só se não tiver matrícula nem histórico)
app.delete('/pacientes/:id', async (req, res) => {
    try {
        const [pacotes] = await db.query(
            'SELECT concluido FROM pacotes WHERE paciente_id = ?', [req.params.id]
        );

        if (pacotes.some(function (p) { return p.concluido == 1; })) {
            return res.status(400).json({ erro: 'Esse paciente tem histórico de tratamento concluído e não pode ser excluído.' });
        }
        if (pacotes.length > 0) {
            return res.status(400).json({ erro: 'Esse paciente tem uma matrícula em andamento. Exclua a matrícula dele na página Matrícula antes.' });
        }

        const [achado] = await db.query('SELECT foto FROM pacientes WHERE id = ?', [req.params.id]);
        await db.query('DELETE FROM pacientes WHERE id = ?', [req.params.id]);

        if (achado[0] && achado[0].foto) {
            fs.unlink(path.join(__dirname, 'public', 'fotos', achado[0].foto), function () {});
        }

        res.json({ ok: true });
       } catch (e) {
        console.log(e);
        res.status(500).json({ erro: 'Não foi possível excluir.' });
    }
});

// excluir MATRÍCULA (pacote)
app.delete('/pacotes/:id', async (req, res) => {
        // excluir MATRÍCULA (pacote)
app.delete('/pacotes/:id', async (req, res) => {
    try {
        await db.query('DELETE FROM presencas WHERE pacote_id = ?', [req.params.id]);
        await db.query('DELETE FROM pacotes WHERE id = ?', [req.params.id]);
        res.json({ ok: true });

    } catch (e) {
        console.log(e);
        res.status(500).json({ erro: 'Não foi possível excluir a matrícula.' });
    }
});

// ===== Matrícula (pacote de sessões) =====

// quantos pacientes em atendimento já usam esse dia e horário
async function vagasUsadas(dia, horario) {
    const [linhas] = await db.query(
        `SELECT COUNT(*) AS total
         FROM horarios h
         JOIN pacotes pc ON pc.id = h.pacote_id
         WHERE h.dia = ? AND h.horario = ? AND pc.concluido = 0`,
        [dia, horario]
    );
    return linhas[0].total;
}

// conclui o tratamento quando as presenças chegam ao total
async function verificarConclusao(pacoteId) {
    const [linhas] = await db.query(
        `SELECT pc.total_sessoes, COUNT(s.id) AS feitas, MAX(s.data) AS ultima
         FROM pacotes pc
         LEFT JOIN presencas s ON s.pacote_id = pc.id AND s.status = 'presenca'
         WHERE pc.id = ?
         GROUP BY pc.id`,
        [pacoteId]
    );
    if (!linhas[0]) return;

    if (linhas[0].feitas >= linhas[0].total_sessoes) {
        await db.query(
            'UPDATE pacotes SET concluido = 1, data_conclusao = ? WHERE id = ?',
            [linhas[0].ultima, pacoteId]
        );
    } else {
        await db.query(
            'UPDATE pacotes SET concluido = 0, data_conclusao = NULL WHERE id = ?',
            [pacoteId]
        );
    }
}

// listar todas as matrículas, com horários e contagem de presenças e faltas
app.get('/pacotes', async (req, res) => {
    const [pacotes] = await db.query(
        `SELECT pc.id, pc.paciente_id, pc.data_inicio, pc.total_sessoes, pc.concluido, pc.data_conclusao,
                p.nome, p.foto,
                (SELECT COUNT(*) FROM presencas s WHERE s.pacote_id = pc.id AND s.status = 'presenca') AS presencas,
                (SELECT COUNT(*) FROM presencas s WHERE s.pacote_id = pc.id AND s.status = 'falta') AS faltas
         FROM pacotes pc
         JOIN pacientes p ON p.id = pc.paciente_id
         ORDER BY p.nome`
    );
    const [horarios] = await db.query('SELECT id, pacote_id, dia, horario FROM horarios ORDER BY dia, horario');

    pacotes.forEach(function (pc) {
        pc.horarios = horarios.filter(function (h) {
            return h.pacote_id === pc.id;
        });
    });

    res.json(pacotes);
});

// criar matrícula: paciente, data de início, total de sessões e horários da semana
app.post('/pacotes', async (req, res) => {
    const { paciente_id, data_inicio, total_sessoes, horarios } = req.body;
    const total = parseInt(total_sessoes);

    if (!paciente_id || !dataValida(data_inicio) || !(total >= 1) || !Array.isArray(horarios) || horarios.length === 0) {
        return res.status(400).json({ erro: 'Preencha o paciente, a data de início, o número de sessões e pelo menos um horário.' });
    }

    for (const h of horarios) {
        if (!(h.dia >= 1 && h.dia <= 6) || !horaValida(h.horario)) {
            return res.status(400).json({ erro: 'Dia ou horário inválido.' });
        }
    }

    try {
        const [abertos] = await db.query(
            'SELECT id FROM pacotes WHERE paciente_id = ? AND concluido = 0', [paciente_id]
        );
        if (abertos.length > 0) {
            return res.status(400).json({ erro: 'Esse paciente já tem um tratamento em andamento.' });
        }

        for (const h of horarios) {
            if (await vagasUsadas(h.dia, h.horario) >= LIMITE_POR_HORARIO) {
                return res.status(400).json({ erro: NOMES_DIAS[h.dia - 1] + ' ' + h.horario + ' já está cheio (' + LIMITE_POR_HORARIO + ' pacientes).' });
            }
        }

        const conexao = await db.getConnection();
        try {
            await conexao.beginTransaction();
            const [novo] = await conexao.query(
                'INSERT INTO pacotes (paciente_id, data_inicio, total_sessoes) VALUES (?, ?, ?)',
                [paciente_id, data_inicio, total]
            );
            for (const h of horarios) {
                await conexao.query(
                    'INSERT INTO horarios (pacote_id, dia, horario) VALUES (?, ?, ?)',
                    [novo.insertId, h.dia, h.horario]
                );
            }
            await conexao.commit();
            res.json({ ok: true, id: novo.insertId });
        } catch (e) {
            await conexao.rollback();
            throw e;
        } finally {
            conexao.release();
        }
    } catch (e) {
        if (e.code === 'ER_DUP_ENTRY') {
            return res.status(400).json({ erro: 'Há um horário repetido.' });
        }
        console.log(e);
        res.status(500).json({ erro: 'Não foi possível salvar.' });
    }
});

// alterar a data de início de uma matrícula
app.post('/pacotes/:id/inicio', async (req, res) => {
    const { data_inicio } = req.body;

    if (!dataValida(data_inicio)) {
        return res.status(400).json({ erro: 'Data inválida.' });
    }

    try {
        const [marcadas] = await db.query(
            'SELECT MIN(data) AS primeira FROM presencas WHERE pacote_id = ?',
            [req.params.id]
        );
        const primeira = marcadas[0].primeira;

        if (primeira && data_inicio > primeira) {
            return res.status(400).json({
                erro: 'Já existe presença ou falta marcada em ' + primeira.split('-').reverse().join('/') + '. Escolha uma data até esse dia.'
            });
        }

        await db.query('UPDATE pacotes SET data_inicio = ? WHERE id = ?', [data_inicio, req.params.id]);
        res.json({ ok: true });
    } catch (e) {
        console.log(e);
        res.status(500).json({ erro: 'Não foi possível salvar.' });
    }
});

// adicionar mais um horário na semana de uma matrícula
app.post('/pacotes/:id/horarios', async (req, res) => {
    const { dia, horario } = req.body;

    if (!(dia >= 1 && dia <= 6) || !horaValida(horario)) {
        return res.status(400).json({ erro: 'Dia ou horário inválido.' });
    }

    try {
        if (await vagasUsadas(dia, horario) >= LIMITE_POR_HORARIO) {
            return res.status(400).json({ erro: 'Esse horário já está cheio (' + LIMITE_POR_HORARIO + ' pacientes).' });
        }
        await db.query(
            'INSERT INTO horarios (pacote_id, dia, horario) VALUES (?, ?, ?)',
            [req.params.id, dia, horario]
        );
        res.json({ ok: true });
    } catch (e) {
        if (e.code === 'ER_DUP_ENTRY') {
            return res.status(400).json({ erro: 'Esse horário já está na matrícula.' });
        }
        console.log(e);
        res.status(500).json({ erro: 'Não foi possível salvar.' });
    }
});

// tirar um horário da semana de uma matrícula
app.delete('/horarios/:id', async (req, res) => {
    await db.query('DELETE FROM horarios WHERE id = ?', [req.params.id]);
    res.json({ ok: true });
});


// ===== Calendário da semana =====
// Devolve as sessões da semana que contém a data "inicio" (formato AAAA-MM-DD).
// Sem "inicio", usa a semana de hoje.
app.get('/calendario', async (req, res) => {
    let base;
    if (dataValida(req.query.inicio)) {
        base = paraData(req.query.inicio);
    } else {
        const hoje = new Date();
        base = new Date(Date.UTC(hoje.getFullYear(), hoje.getMonth(), hoje.getDate()));
    }

    const segunda = segundaDaSemana(base);
    const sabado = somarDias(segunda, 5);
    const textoSegunda = paraTexto(segunda);
    const textoSabado = paraTexto(sabado);

    const [pacotes] = await db.query(
        `SELECT pc.id, pc.paciente_id, pc.data_inicio, pc.total_sessoes, p.nome, p.foto
         FROM pacotes pc
         JOIN pacientes p ON p.id = pc.paciente_id
         WHERE pc.data_inicio <= ?`,
        [textoSabado]
    );
    const [horarios] = await db.query('SELECT pacote_id, dia, horario FROM horarios');
    const [presencas] = await db.query(
        'SELECT pacote_id, data, horario, status FROM presencas WHERE data <= ?',
        [textoSabado]
    );

    const sessoes = [];

    for (const pc of pacotes) {
        const dias = horarios.filter(function (h) {
            return h.pacote_id === pc.id;
        });

        const marcadas = new Map();
        presencas.forEach(function (s) {
            if (s.pacote_id === pc.id) marcadas.set(s.data + '|' + s.horario, s.status);
        });

        // todas as sessões previstas, desde o início até o fim da semana pedida
        const inicio = paraData(pc.data_inicio);
        const previstas = [];
        for (let semana = segundaDaSemana(inicio); semana <= segunda; semana = somarDias(semana, 7)) {
            for (const h of dias) {
                const data = somarDias(semana, h.dia - 1);
                if (data < inicio) continue;
                previstas.push({ data: paraTexto(data), horario: h.horario, dia: h.dia });
            }
        }
        previstas.sort(function (a, b) {
            return (a.data + a.horario).localeCompare(b.data + b.horario);
        });

        // percorre em ordem: presença conta, falta não conta, e as que ainda não foram
        // marcadas só aparecem enquanto o total de sessões não for atingido
        let feitas = 0;
        let pendentes = 0;

        for (const o of previstas) {
            const status = marcadas.get(o.data + '|' + o.horario) || null;
            let numero = null;

            if (status === 'presenca') {
                feitas++;
                numero = feitas;
            } else if (status === null) {
                numero = feitas + pendentes + 1;
                pendentes++;
                if (numero > pc.total_sessoes) continue;
            }

            if (o.data >= textoSegunda && o.data <= textoSabado) {
                sessoes.push({
                    pacote_id: pc.id,
                    paciente_id: pc.paciente_id,
                    nome: pc.nome,
                    foto: pc.foto,
                    data: o.data,
                    horario: o.horario,
                    dia: o.dia,
                    status: status,
                    numero: numero,
                    total: pc.total_sessoes
                });
            }
        }
    }

    res.json({ segunda: textoSegunda, sabado: textoSabado, sessoes: sessoes });
});

// marcar presença ou falta de uma sessão (ou limpar a marcação)
app.post('/sessoes', async (req, res) => {
    const { pacote_id, data, horario, status } = req.body;

    if (!pacote_id || !dataValida(data) || !horaValida(horario) || !['presenca', 'falta', 'limpar'].includes(status)) {
        return res.status(400).json({ erro: 'Dados inválidos.' });
    }

    try {
        const [existe] = await db.query(
            'SELECT id FROM horarios WHERE pacote_id = ? AND dia = ? AND horario = ?',
            [pacote_id, diaDaSemana(data), horario]
        );
        if (existe.length === 0) {
            return res.status(400).json({ erro: 'Esse paciente não tem sessão nesse dia e horário.' });
        }

        if (status === 'limpar') {
            await db.query(
                'DELETE FROM presencas WHERE pacote_id = ? AND data = ? AND horario = ?',
                [pacote_id, data, horario]
            );
        } else {
            await db.query(
                `INSERT INTO presencas (pacote_id, data, horario, status) VALUES (?, ?, ?, ?)
                 ON DUPLICATE KEY UPDATE status = VALUES(status)`,
                [pacote_id, data, horario, status]
            );
        }

        await verificarConclusao(pacote_id);
        res.json({ ok: true });
    } catch (e) {
        console.log(e);
        res.status(500).json({ erro: 'Não foi possível salvar.' });
    }
});


// ===== Grade antiga (vai ser trocada pelo calendário) =====

app.get('/matriculas', async (req, res) => {
    const [linhas] = await db.query(
        `SELECT m.id, m.paciente_id, m.dia, m.horario, p.nome, p.foto
         FROM matriculas m
         JOIN pacientes p ON p.id = m.paciente_id
         ORDER BY p.nome`
    );
    res.json(linhas);
});

app.post('/matriculas', async (req, res) => {
    const { paciente_id, dia, horario } = req.body;

    if (!paciente_id || !dia || dia < 1 || dia > 6 || !horario) {
        return res.status(400).json({ erro: 'Dados incompletos.' });
    }

    try {
        const [conta] = await db.query(
            'SELECT COUNT(*) AS total FROM matriculas WHERE dia = ? AND horario = ?',
            [dia, horario]
        );
        if (conta[0].total >= LIMITE_POR_HORARIO) {
            return res.status(400).json({ erro: 'Esse horário já está cheio (' + LIMITE_POR_HORARIO + ' pacientes).' });
        }

        await db.query(
            'INSERT INTO matriculas (paciente_id, dia, horario) VALUES (?, ?, ?)',
            [paciente_id, dia, horario]
        );
        res.json({ ok: true });
    } catch (e) {
        if (e.code === 'ER_DUP_ENTRY') {
            return res.status(400).json({ erro: 'Esse paciente já está nesse horário.' });
        }
        console.log(e);
        res.status(500).json({ erro: 'Não foi possível salvar.' });
    }
});

app.delete('/matriculas/:id', async (req, res) => {
    await db.query('DELETE FROM matriculas WHERE id = ?', [req.params.id]);
    res.json({ ok: true });
});


// ===== Arquivos do site =====

app.use(express.static(path.join(__dirname, 'public')));

// Avisos de erro (foto grande, arquivo que não é imagem)
app.use((erro, req, res, next) => {
    if (erro.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({ erro: 'Foto muito grande. O limite é 10 MB.' });
    }
    if (erro.message === 'tipo-invalido') {
        return res.status(400).json({ erro: 'Escolha uma imagem (JPG, PNG ou WEBP).' });
    }
    console.log(erro);
    res.status(500).json({ erro: 'Erro no servidor.' });
});

// Liga o servidor e avisa se a porta 3000 já estiver ocupada
app.listen(3000, function (erro) {
    if (erro) {
        console.log('NÃO LIGOU:', erro.message);
        process.exit(1);
    }
    console.log('Site em http://localhost:3000');
});