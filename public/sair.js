document.addEventListener('click', async function (e) {
    if (!e.target.closest('.sair')) return;

    try {
        await fetch('/logout', { method: 'POST' });
    } catch (erro) {
        console.error(erro);
    }
    window.location.href = '/';
});