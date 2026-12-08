(function () {
    const campo = document.querySelector('input.busca');
    if (!campo) return;

    const diasCurtos = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
    let pacientes = [];
    let pacotes = [];
    let pronto = Promise.resolve(false);

    // ----- estilo da busca (usa as cores do index.css) -----

    const estilo = document.createElement('style');
    estilo.textContent = `
        .busca-caixa { position: relative; max-width: 320px; }
        .busca-caixa .busca { max-width: none; }

        .busca-lista {
            position: absolute; top: calc(100% + 6px); left: 0; right: 0; z-index: 40;
            background: #fff; border: 1px solid var(--linha); border-radius: 8px;
            box-shadow: 0 4px 14px rgba(0, 0, 0, 0.08); overflow: hidden;
        }
        .busca-lista[hidden] { display: none; }

        .busca-item {
            display: flex; align-items: center; gap: 10px; padding: 9px 12px;
            border-bottom: 1px solid var(--linha); cursor: pointer;
        }
        .busca-item:last-child { border-bottom: none; }
        .busca-item:hover { background: var(--fundo); }
        .busca-item strong { display: block; font-size: 0.82rem; }
        .busca-item small { font-size: 0.72rem; color: var(--texto-suave); }

        .busca-mini {
            width: 30px; height: 30px; border-radius: 50%; object-fit: cover;
            background: var(--verde-claro); color: var(--verde-escuro);
            display: flex; align-items: center; justify-content: center;
            font-size: 0.8rem; font-weight: 600; flex-shrink: 0;
        }

        .busca-selo {
            margin-left: auto; font-size: 0.68rem; font-weight: 600; white-space: nowrap;
            border-radius: 10px; padding: 2px 8px;
            background: var(--verde-claro); color: var(--verde-escuro);
        }
        .busca-selo.espera { background: #FDF1DC; color: #8A5A12; }
        .busca-selo.concluido, .busca-selo.cadastrado { background: #E8ECF0; color: #4A5A6A; }

        .busca-vazio { padding: 12px; font-size: 0.8rem; color: var(--texto-suave); }

        .ficha-fundo {
            position: fixed; top: 0; left: 0; right: 0; bottom: 0; z-index: 100;
            background: rgba(30, 40, 50, 0.4);
            display: flex; align-items: center; justify-content: center;
        }
        .ficha {
            background: #fff; border-radius: 8px; padding: 22px; width: 100%;
            max-width: 420px; max-height: 90vh; overflow: auto;
        }
        .ficha-topo { display: flex; align-items: center; gap: 14px; margin-bottom: 14px; }
        .ficha-topo .busca-mini { width: 56px; height: 56px; font-size: 1.3rem; }
        .ficha-topo h3 { font-size: 1.05rem; margin-bottom: 4px; }
        .ficha-topo .busca-selo { margin-left: 0; }
        .ficha-linha {
            padding: 9px 0; border-top: 1px solid var(--linha);
            font-size: 0.82rem; color: var(--texto-suave); line-height: 1.6;
        }
        .ficha-linha strong { color: var(--texto); }
        .ficha-etiqueta {
            display: inline-block; margin: 4px 6px 0 0; padding: 2px 10px; border-radius: 12px;
            background: var(--verde-claro); color: var(--verde-escuro);
            font-size: 0.72rem; font-weight: 600;
        }
        .ficha-botoes { display: flex; gap: 8px; margin-top: 16px; }
        .ficha-botoes a, .ficha-botoes button {
            flex: 1; text-align: center; padding: 9px; border-radius: 6px;
            font-family: inherit; font-size: 0.82rem; font-weight: 600;
            text-decoration: none; cursor: pointer;
        }
        .ficha-botoes a { background: var(--verde); color: #fff; border: 1px solid var(--verde); }
        .ficha-botoes button { background: #fff; color: var(--texto-suave); border: 1px solid var(--linha-campo); }
    `;
    document.head.appendChild(estilo);

    // ----- a lista de resultados fica logo abaixo do campo -----

    const caixa = document.createElement('div');
    caixa.className = 'busca-caixa';
    campo.parentNode.insertBefore(caixa, campo);
    caixa.appendChild(campo);

    const lista = document.createElement('div');
    lista.className = 'busca-lista';
    lista.hidden = true;
    caixa.appendChild(lista);

    // ----- funções de ajuda -----

    function criar(tag, classe, texto) {
        const el = document.createElement(tag);
        if (classe) el.className = classe;
        if (texto) el.textContent = texto;
        return el;
    }

    function semAcento(texto) {
        return texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    }

    function dataBR(texto) {
        if (!texto) return '';
        const p = texto.split('-');
        return p[2] + '/' + p[1] + '/' + p[0];
    }

    function avatar(p) {
        if (p.foto) {
            const img = criar('img', 'busca-mini');
            img.src = '/fotos/' + p.foto;
            return img;
        }
        return criar('div', 'busca-mini', p.nome.charAt(0).toUpperCase());
    }

    async function carregarDados() {
        try {
            const r1 = await fetch('/pacientes');
            pacientes = await r1.json();
            const r2 = await fetch('/pacotes');
            pacotes = await r2.json();
            return true;
        } catch (e) {
            return false;
        }
    }

    // em atendimento, na lista de espera, concluído ou só cadastrado
    function situacao(p) {
        const meus = pacotes.filter(function (x) { return x.paciente_id === p.id; });

        const aberto = meus.find(function (x) { return x.concluido == 0; });
        if (aberto) return { chave: 'atendimento', rotulo: 'Em atendimento', pacote: aberto };

        if (p.lista_espera == 1) return { chave: 'espera', rotulo: 'Lista de espera', pacote: null };

        const concluidos = meus
            .filter(function (x) { return x.concluido == 1; })
            .sort(function (a, b) { return (b.data_conclusao || '').localeCompare(a.data_conclusao || ''); });
        if (concluidos.length > 0) return { chave: 'concluido', rotulo: 'Concluído', pacote: concluidos[0] };

        return { chave: 'cadastrado', rotulo: 'Cadastrado', pacote: null };
    }

    // ----- lista de resultados -----

    function mostrarMensagem(texto) {
        lista.innerHTML = '';
        lista.appendChild(criar('div', 'busca-vazio', texto));
        lista.hidden = false;
    }

    function desenharResultados(termo) {
        const achados = pacientes.filter(function (p) {
            return semAcento(p.nome).includes(termo);
        });

        // quem começa com o que foi digitado vem primeiro
        achados.sort(function (a, b) {
            return semAcento(b.nome).startsWith(termo) - semAcento(a.nome).startsWith(termo);
        });

        if (achados.length === 0) {
            mostrarMensagem('Nenhum paciente encontrado.');
            return;
        }

        lista.innerHTML = '';

        achados.slice(0, 8).forEach(function (p) {
            const s = situacao(p);
            const item = criar('div', 'busca-item');
            item.appendChild(avatar(p));

            const texto = criar('div');
            texto.appendChild(criar('strong', '', p.nome));
            texto.appendChild(criar('small', '', p.telefone || 'Sem telefone'));
            item.appendChild(texto);

            item.appendChild(criar('span', 'busca-selo ' + s.chave, s.rotulo));
            item.addEventListener('click', function () {
                abrirFicha(p);
            });

            lista.appendChild(item);
        });

        lista.hidden = false;
    }

    // ----- ficha do paciente -----

    function linhaFicha(titulo, texto) {
        const linha = criar('div', 'ficha-linha');
        linha.appendChild(criar('strong', '', titulo + ': '));
        linha.appendChild(document.createTextNode(texto));
        return linha;
    }

    function abrirFicha(p) {
        lista.hidden = true;
        const s = situacao(p);

        const fundo = criar('div', 'ficha-fundo');
        const ficha = criar('div', 'ficha');

        const topo = criar('div', 'ficha-topo');
        topo.appendChild(avatar(p));
        const nomes = criar('div');
        nomes.appendChild(criar('h3', '', p.nome));
        nomes.appendChild(criar('span', 'busca-selo ' + s.chave, s.rotulo));
        topo.appendChild(nomes);
        ficha.appendChild(topo);

        ficha.appendChild(linhaFicha('Telefone', p.telefone || 'Não informado'));
        ficha.appendChild(linhaFicha('Endereço', p.endereco || 'Não informado'));

        if (s.pacote) {
            const pc = s.pacote;
            const faltas = pc.faltas + (pc.faltas == 1 ? ' falta' : ' faltas');

            ficha.appendChild(linhaFicha('Sessões', pc.presencas + ' de ' + pc.total_sessoes + ' presenças · ' + faltas));

            let datas = dataBR(pc.data_inicio);
            if (pc.concluido == 1) datas += ' · Concluído em ' + dataBR(pc.data_conclusao);
            ficha.appendChild(linhaFicha('Início', datas));

            if (pc.horarios.length > 0) {
                const horarios = criar('div', 'ficha-linha');
                horarios.appendChild(criar('strong', '', 'Horários:'));
                horarios.appendChild(document.createElement('br'));
                pc.horarios.forEach(function (h) {
                    horarios.appendChild(criar('span', 'ficha-etiqueta', diasCurtos[h.dia - 1] + ' ' + h.horario));
                });
                ficha.appendChild(horarios);
            }
        }

        const botoes = criar('div', 'ficha-botoes');

        const editar = criar('a', '', 'Editar cadastro');
        editar.href = 'cadastrar.html?editar=' + p.id;
        botoes.appendChild(editar);

        const fechar = criar('button', '', 'Fechar');
        fechar.type = 'button';
        fechar.addEventListener('click', function () {
            fundo.remove();
        });
        botoes.appendChild(fechar);

        ficha.appendChild(botoes);
        fundo.appendChild(ficha);

        fundo.addEventListener('click', function (e) {
            if (e.target === fundo) fundo.remove();
        });

        document.body.appendChild(fundo);
    }

    // ----- o campo de busca -----

    // busca os dados mais recentes quando o campo é clicado
    campo.addEventListener('focus', function () {
        pronto = carregarDados();
    });

    campo.addEventListener('input', async function () {
        const termo = semAcento(campo.value.trim());

        if (!termo) {
            lista.hidden = true;
            return;
        }

        const ok = await pronto;
        if (!ok) {
            mostrarMensagem('Não foi possível buscar. Entre de novo no site.');
            return;
        }

        desenharResultados(termo);
    });

    campo.addEventListener('keydown', function (e) {
        if (e.key === 'Escape') lista.hidden = true;

        if (e.key === 'Enter') {
            const primeiro = lista.querySelector('.busca-item');
            if (primeiro) primeiro.click();
        }
    });

    document.addEventListener('click', function (e) {
        if (!caixa.contains(e.target)) lista.hidden = true;
    });
})();