// Servidor WebSocket local do auxiliar. Protocolo em docs/AUXILIAR.md.
// - Escuta SÓ em 127.0.0.1 (nunca na rede).
// - Aceita o upgrade só com Host local e Origin do nosso site (Handshake.Avaliar); senão, HTTP 403.
// - A 1ª mensagem precisa trazer o código da sessão. Código errado: erro e fechamento (4001).
//   Na 5ª tentativa errada o código é trocado por outro (força bruta não adianta).
// - Uma sessão por vez: uma conexão nova e autorizada substitui a anterior (4002).
// - Só captura enquanto há um site conectado e autorizado.
using System.Net;
using System.Net.Sockets;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using System.Threading.Channels;

namespace PragasAuxiliar;

sealed record Config(int Porta, string? TokenFixo, IReadOnlySet<string> Origens, bool Tom);

sealed class PortaIndisponivel(int porta, string motivo) : Exception($"porta {porta}: {motivo}")
{
    public int Porta { get; } = porta;
}

/// <summary>Códigos de fechamento do WebSocket (faixa 4000-4999, livre para aplicações).</summary>
static class Fechamento
{
    public const int MENSAGEM_INVALIDA = 4000, TOKEN_INCORRETO = 4001, SUBSTITUIDA = 4002, VERSAO = 4003, TEMPO_ESGOTADO = 4004, OCUPADO = 4005;
}

sealed class Servidor(Config cfg, Action<string> log)
{
    public const int VERSAO = 1;
    public const int PORTA_PADRAO = 47913;
    const int MAX_TENTATIVAS = 5;

    readonly object trava = new();
    string token = cfg.TokenFixo ?? Codigo.Novo();
    int falhas;
    Sessao? atual;

    public async Task Rodar(CancellationToken ct)
    {
        var ouvinte = new TcpListener(IPAddress.Loopback, cfg.Porta);
        ouvinte.Server.ExclusiveAddressUse = true; // nenhum outro programa "divide" a porta conosco
        try
        {
            ouvinte.Start();
        }
        catch (SocketException e) when (e.SocketErrorCode is SocketError.AddressAlreadyInUse or SocketError.AccessDenied)
        {
            throw new PortaIndisponivel(cfg.Porta, e.SocketErrorCode == SocketError.AddressAlreadyInUse
                ? "já está em uso (o auxiliar já está aberto?)"
                : "reservada pelo Windows (netsh int ipv4 show excludedportrange protocol=tcp)");
        }
        log($"Ouvindo em ws://127.0.0.1:{cfg.Porta}{Handshake.CAMINHO} (só neste PC, nunca na rede).");
        log($"Sites autorizados: {string.Join(", ", cfg.Origens)}");
        if (cfg.TokenFixo is null) MostrarCodigo();
        try
        {
            while (true)
            {
                var tcp = await ouvinte.AcceptTcpClientAsync(ct);
                _ = Task.Run(() => Atender(tcp, ct));
            }
        }
        catch (OperationCanceledException)
        {
            // Ctrl+C
        }
        finally
        {
            ouvinte.Stop();
        }
    }

    void MostrarCodigo()
    {
        log("");
        log($"   CÓDIGO DO AUXILIAR:  {Codigo.Exibir(token)}");
        log("   Digite este código no site (Áudio: Auxiliar). Ele muda cada vez que o auxiliar abre.");
        log("");
    }

    async Task Atender(TcpClient tcp, CancellationToken ct)
    {
        using var _ = tcp;
        try
        {
            tcp.NoDelay = true;
            var s = tcp.GetStream();
            var pedido = await LerPedido(s, ct);
            if (pedido is null) return;
            var v = Handshake.Avaliar(pedido, cfg.Origens, cfg.Porta);
            if (!v.Aceito)
            {
                log($"Conexão recusada: {v.Motivo}.");
                await Escrever(s, "HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n", ct);
                return;
            }
            await Escrever(s, $"HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: {v.Aceite}\r\n\r\n", ct);
            using var ws = WebSocket.CreateFromStream(s, new WebSocketCreationOptions { IsServer = true, KeepAliveInterval = TimeSpan.FromSeconds(15) });
            await Autorizar(ws, ct);
        }
        catch (Exception e) when (e is IOException or WebSocketException or OperationCanceledException or SocketException)
        {
            // conexão caiu no meio: nada a fazer
        }
    }

    async Task Autorizar(WebSocket ws, CancellationToken ct)
    {
        var texto = await ReceberTexto(ws, TimeSpan.FromSeconds(5), ct);
        if (texto is null)
        {
            await Fechar(ws, Fechamento.TEMPO_ESGOTADO, "sem ola em 5 s");
            return;
        }
        var ola = LerOla(texto);
        if (ola is null)
        {
            await Enviar(ws, Json.Erro("mensagem_invalida"), ct);
            await Fechar(ws, Fechamento.MENSAGEM_INVALIDA, "mensagem_invalida");
            return;
        }
        if (ola.Value.versao != VERSAO)
        {
            await Enviar(ws, Json.Erro("versao_incompativel"), ct);
            await Fechar(ws, Fechamento.VERSAO, "versao_incompativel");
            return;
        }

        bool ok, trocou = false;
        lock (trava)
        {
            ok = Codigo.Confere(ola.Value.token, token);
            if (ok) falhas = 0;
            else if (++falhas >= MAX_TENTATIVAS)
            {
                // Com --token (site que abriu o auxiliar), ninguém conhece o novo: fica bloqueado até reabrir.
                falhas = 0;
                token = Codigo.Novo();
                trocou = true;
            }
        }
        if (!ok)
        {
            log("Código do auxiliar incorreto.");
            if (trocou)
            {
                log($"{MAX_TENTATIVAS} tentativas erradas: o código foi trocado.");
                if (cfg.TokenFixo is null) MostrarCodigo();
            }
            await Enviar(ws, Json.Erro("token_incorreto"), ct);
            await Fechar(ws, Fechamento.TOKEN_INCORRETO, "token_incorreto");
            return;
        }

        var sessao = new Sessao(ws, cfg, log);
        Sessao? anterior;
        bool ocupado;
        lock (trava)
        {
            anterior = atual;
            // "substituir": false = conexão automática da página: não derruba quem está usando.
            ocupado = anterior is not null && !ola.Value.substituir;
            if (!ocupado) atual = sessao;
        }
        if (ocupado)
        {
            await Enviar(ws, Json.Erro("ocupado"), ct);
            await Fechar(ws, Fechamento.OCUPADO, "ocupado");
            return;
        }
        anterior?.Substituir();
        log("Site conectado: capturando.");
        try
        {
            await sessao.Rodar(ct);
        }
        finally
        {
            lock (trava) if (atual == sessao) atual = null;
            log("Site desconectado: a captura parou.");
        }
    }

    static (string token, int versao, bool substituir)? LerOla(string texto)
    {
        try
        {
            using var doc = JsonDocument.Parse(texto);
            var r = doc.RootElement;
            if (r.ValueKind != JsonValueKind.Object) return null;
            if (!r.TryGetProperty("tipo", out var tipo) || tipo.GetString() != "ola") return null;
            if (!r.TryGetProperty("token", out var tk) || tk.ValueKind != JsonValueKind.String) return null;
            if (!r.TryGetProperty("versao", out var vs) || !vs.TryGetInt32(out var versao)) return null;
            // "substituir" é opcional (padrão: true). Só false quando é false de verdade.
            var substituir = !(r.TryGetProperty("substituir", out var sb) && sb.ValueKind == JsonValueKind.False);
            return (tk.GetString()!, versao, substituir);
        }
        catch (JsonException)
        {
            return null;
        }
    }

    /// <summary>Lê o pedido HTTP até a linha em branco: no máximo 8 KiB e 5 s.</summary>
    static async Task<string?> LerPedido(NetworkStream s, CancellationToken ct)
    {
        using var prazo = CancellationTokenSource.CreateLinkedTokenSource(ct);
        prazo.CancelAfter(TimeSpan.FromSeconds(5));
        var buf = new byte[8192];
        var n = 0;
        try
        {
            while (n < buf.Length)
            {
                var lidos = await s.ReadAsync(buf.AsMemory(n), prazo.Token);
                if (lidos == 0) return null;
                n += lidos;
                var fim = buf.AsSpan(0, n).IndexOf("\r\n\r\n"u8);
                // O cliente só manda dados depois do 101: bytes além do cabeçalho são recusados.
                if (fim >= 0) return fim + 4 == n ? Encoding.ASCII.GetString(buf, 0, fim + 4) : null;
            }
        }
        catch (OperationCanceledException)
        {
            // prazo
        }
        return null;
    }

    static Task Escrever(NetworkStream s, string texto, CancellationToken ct) =>
        s.WriteAsync(Encoding.ASCII.GetBytes(texto), ct).AsTask();

    /// <summary>Uma mensagem de texto de até 1 KiB, dentro do prazo; null se não vier.</summary>
    public static async Task<string?> ReceberTexto(WebSocket ws, TimeSpan prazo, CancellationToken ct)
    {
        using var limite = CancellationTokenSource.CreateLinkedTokenSource(ct);
        limite.CancelAfter(prazo);
        var buf = new byte[1024];
        var n = 0;
        try
        {
            while (true)
            {
                var r = await ws.ReceiveAsync(buf.AsMemory(n), limite.Token);
                if (r.MessageType != WebSocketMessageType.Text) return null;
                n += r.Count;
                if (r.EndOfMessage) return Encoding.UTF8.GetString(buf, 0, n);
                if (n == buf.Length) return null;
            }
        }
        catch (OperationCanceledException)
        {
            return null;
        }
    }

    public static Task Enviar(WebSocket ws, string texto, CancellationToken ct) =>
        ws.SendAsync(new ReadOnlyMemory<byte>(Encoding.UTF8.GetBytes(texto)), WebSocketMessageType.Text, true, ct).AsTask();

    public static async Task Fechar(WebSocket ws, int codigo, string motivo)
    {
        try
        {
            using var prazo = new CancellationTokenSource(TimeSpan.FromSeconds(2));
            if (ws.State is WebSocketState.Open or WebSocketState.CloseReceived)
                await ws.CloseOutputAsync((WebSocketCloseStatus)codigo, motivo, prazo.Token);
        }
        catch (Exception e) when (e is WebSocketException or OperationCanceledException or IOException)
        {
            // já caiu
        }
    }
}

/// <summary>Mensagens de texto do auxiliar (JSON).</summary>
static class Json
{
    public static string Erro(string codigo, string? detalhe = null) =>
        JsonSerializer.Serialize(detalhe is null
            ? new Dictionary<string, object?> { ["tipo"] = "erro", ["codigo"] = codigo }
            : new Dictionary<string, object?> { ["tipo"] = "erro", ["codigo"] = codigo, ["detalhe"] = detalhe });

    public static string Pronto() => JsonSerializer.Serialize(new Dictionary<string, object?>
    {
        ["tipo"] = "pronto", ["versao"] = Servidor.VERSAO, ["taxa"] = 48000, ["canais"] = 2, ["formato"] = "s16le",
    });

    public static string Estado(string fonte, string? excluindo, int discordsAbertos) => JsonSerializer.Serialize(new Dictionary<string, object?>
    {
        ["tipo"] = "estado", ["fonte"] = fonte, ["excluindo"] = excluindo, ["discords"] = discordsAbertos,
    });
}

/// <summary>Uma conexão autorizada: captura, fila de áudio e envio.</summary>
sealed class Sessao(WebSocket ws, Config cfg, Action<string> log)
{
    readonly CancellationTokenSource fim = new();
    /// <summary>Cerca de 0,5 s de áudio. Se o site parar de ler, descarta o mais antigo (nunca cresce sem limite).</summary>
    readonly Channel<byte[]> fila = Channel.CreateBounded<byte[]>(new BoundedChannelOptions(50)
    {
        FullMode = BoundedChannelFullMode.DropOldest, SingleReader = true,
    });
    readonly SemaphoreSlim vez = new(1, 1);
    int codigoFim = (int)WebSocketCloseStatus.NormalClosure;

    public void Substituir()
    {
        codigoFim = Fechamento.SUBSTITUIDA;
        fim.Cancel();
    }

    public async Task Rodar(CancellationToken ct)
    {
        // Cancelar um ReceiveAsync/SendAsync pendente ABORTA o WebSocket (sem código de fechamento).
        // Por isso o token só para a captura e a leitura da fila; o fim é pelo Close.
        using var ligado = CancellationTokenSource.CreateLinkedTokenSource(ct, fim.Token);
        var t = ligado.Token;
        await EnviarTexto(Json.Pronto(), t);
        var captura = Task.Factory.StartNew(() => Capturar(t), t, TaskCreationOptions.LongRunning, TaskScheduler.Default);
        var envio = EnviarAudio(t);
        var recepcao = Receber();
        var cancelado = Task.Delay(Timeout.Infinite, t);
        await Task.WhenAny(recepcao, envio, captura, cancelado);
        ligado.Cancel();
        await Ignorar(Task.WhenAll(captura, envio));
        await vez.WaitAsync();
        await Servidor.Fechar(ws, codigoFim, codigoFim == Fechamento.SUBSTITUIDA ? "substituida" : "fim");
        await Ignorar(Task.WhenAny(recepcao, Task.Delay(2000)));
    }

    static async Task Ignorar(Task tarefa)
    {
        try
        {
            await tarefa;
        }
        catch (Exception e) when (e is OperationCanceledException or WebSocketException or IOException or ChannelClosedException)
        {
            // encerrando
        }
    }

    void Entregar(byte[] pacote) => fila.Writer.TryWrite(pacote);

    async Task EnviarAudio(CancellationToken t)
    {
        await foreach (var pacote in fila.Reader.ReadAllAsync(t))
        {
            await vez.WaitAsync(t);
            try
            {
                await ws.SendAsync(pacote, WebSocketMessageType.Binary, true, CancellationToken.None);
            }
            finally
            {
                vez.Release();
            }
        }
    }

    async Task EnviarTexto(string texto, CancellationToken t)
    {
        await vez.WaitAsync(t);
        try
        {
            await Servidor.Enviar(ws, texto, CancellationToken.None);
        }
        finally
        {
            vez.Release();
        }
    }

    /// <summary>O site não manda nada depois do "ola" (na etapa 2: "encerrar"). Só detecta o fechamento.</summary>
    async Task Receber()
    {
        var buf = new byte[1024];
        while (true)
        {
            var r = await ws.ReceiveAsync(buf.AsMemory(), CancellationToken.None);
            if (r.MessageType == WebSocketMessageType.Close) return;
        }
    }

    /// <summary>Captura tudo menos o Discord, e recomeça quando o Discord abre ou fecha.</summary>
    void Capturar(CancellationToken t)
    {
        if (cfg.Tom)
        {
            _ = EnviarTexto(Json.Estado("tom", null, 0), t);
            Captura.Tom(Entregar, t);
            return;
        }
        while (!t.IsCancellationRequested)
        {
            var (discord, abertos) = Processos.Discord(Processos.Listar());
            // Sem Discord aberto, exclui o próprio auxiliar (que não toca nada): fica o som do PC inteiro.
            var pid = discord?.Pid ?? (uint)Environment.ProcessId;
            log(discord is null ? "Discord fechado: capturando todo o som do PC." : $"Capturando tudo, menos o {discord.Nome} (PID {discord.Pid}).");
            if (abertos > 1) log($"Há {abertos} Discords abertos; só um é excluído (o que está com som).");
            _ = EnviarTexto(Json.Estado("wasapi", discord?.Nome, abertos), t);

            using var troca = CancellationTokenSource.CreateLinkedTokenSource(t);
            _ = Vigiar(discord?.Pid, troca);
            try
            {
                Captura.Transmitir(pid, Modo.Excluir, Entregar, troca.Token);
            }
            catch (FalhaApi e)
            {
                log($"A captura falhou em {e.Etapa} (HRESULT 0x{e.Hr:X8}). Tentando de novo em 3 s.");
                _ = EnviarTexto(Json.Erro("captura_falhou", $"{e.Etapa}: 0x{e.Hr:X8}"), t);
                t.WaitHandle.WaitOne(3000);
            }
            finally
            {
                troca.Cancel();
            }
        }
    }

    /// <summary>A cada 2 s, confere se o Discord abriu, fechou ou trocou; se sim, cancela a captura atual.</summary>
    static async Task Vigiar(uint? pidAtual, CancellationTokenSource troca)
    {
        try
        {
            while (true)
            {
                await Task.Delay(2000, troca.Token);
                if (Processos.Discord(Processos.Listar()).escolhido?.Pid != pidAtual)
                {
                    troca.Cancel();
                    return;
                }
            }
        }
        catch (Exception e) when (e is OperationCanceledException or ObjectDisposedException or FalhaApi)
        {
            // captura encerrada
        }
    }
}
