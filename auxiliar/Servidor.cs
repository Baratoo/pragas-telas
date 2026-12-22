// Servidor WebSocket local do auxiliar. Protocolo em docs/AUXILIAR.md.
// - Escuta SÓ em 127.0.0.1 (nunca na rede).
// - Aceita o upgrade só com Host local e Origin do nosso site (Handshake.Avaliar); senão, HTTP 403.
// - A 1ª mensagem precisa trazer o código da sessão. Código errado: erro e fechamento (4001).
//   Na 5ª tentativa errada o código é trocado por outro (força bruta não adianta).
// - Uma sessão por vez: uma conexão nova de um clique substitui a anterior (4002); uma automática
//   recebe "ocupado" (4005).
// - Só captura enquanto há um site conectado e autorizado.
// - Aberto pelo site (pragas://), fecha sozinho: no "encerrar", quando o site desconecta, ou se
//   ninguém conectar em 60 s. Se já houver um auxiliar rodando, entrega o código a ele e sai.
using System.IO.Pipes;
using System.Net;
using System.Net.Sockets;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using System.Threading.Channels;

namespace PragasAuxiliar;

sealed record Config(int Porta, string? TokenFixo, IReadOnlySet<string> Origens, bool Tom, bool SairSozinho);

sealed class PortaIndisponivel(int porta, string motivo) : Exception($"porta {porta}: {motivo}")
{
    public int Porta { get; } = porta;
}

/// <summary>Códigos de fechamento do WebSocket (faixa 4000-4999, livre para aplicações).</summary>
static class Fechamento
{
    public const int MENSAGEM_INVALIDA = 4000, TOKEN_INCORRETO = 4001, SUBSTITUIDA = 4002, VERSAO = 4003, TEMPO_ESGOTADO = 4004, OCUPADO = 4005;
}

enum FimDoServidor { Encerrado, CodigoEntregue }

sealed class Servidor(Config cfg, Action<string> log)
{
    public const int VERSAO = 1;
    public const int PORTA_PADRAO = 47913;
    const int MAX_TENTATIVAS = 5;

    public static string VersaoApp => typeof(Servidor).Assembly.GetName().Version?.ToString(3) ?? "0.0.0";

    readonly object trava = new();
    readonly CancellationTokenSource fim = new();
    readonly List<Task> atendimentos = [];
    string token = cfg.TokenFixo ?? Codigo.Novo();
    int falhas;
    int geracaoSaida;
    Sessao? atual;

    string NomePipe => $"pragas-telas-auxiliar-{cfg.Porta}";

    public async Task<FimDoServidor> Rodar(CancellationToken externo)
    {
        using var ligado = CancellationTokenSource.CreateLinkedTokenSource(externo, fim.Token);
        var ct = ligado.Token;
        var ouvinte = Abrir();
        if (ouvinte is null && cfg.TokenFixo is not null)
        {
            // Já há um auxiliar nesta porta: o site abriu outro com um código novo. Entrega e sai.
            if (await EntregarCodigo(cfg.TokenFixo))
            {
                log("Já havia um auxiliar aberto: o código novo foi entregue a ele.");
                return FimDoServidor.CodigoEntregue;
            }
            // Sem resposta no pipe: o outro pode estar fechando. Espera a porta soltar (até 3 s).
            for (var i = 0; i < 12 && ouvinte is null; i++)
            {
                await Task.Delay(250, ct);
                ouvinte = Abrir();
            }
        }
        if (ouvinte is null) throw new PortaIndisponivel(cfg.Porta, "já está em uso (o auxiliar já está aberto?)");
        log($"Pragas Telas: auxiliar {VersaoApp}. Ouvindo em ws://127.0.0.1:{cfg.Porta}{Handshake.CAMINHO} (só neste PC, nunca na rede).");
        log($"Sites autorizados: {string.Join(", ", cfg.Origens)}");
        if (cfg.TokenFixo is null) MostrarCodigo();
        var pipe = OuvirPipe(ct);
        if (cfg.SairSozinho) AgendarSaida(TimeSpan.FromSeconds(60), "ninguém conectou em 60 s");
        try
        {
            while (true)
            {
                var tcp = await ouvinte.AcceptTcpClientAsync(ct);
                lock (atendimentos)
                {
                    atendimentos.RemoveAll(t => t.IsCompleted);
                    atendimentos.Add(Task.Run(() => Atender(tcp, ct)));
                }
            }
        }
        catch (OperationCanceledException)
        {
            // Ctrl+C, "encerrar" ou saída automática
        }
        finally
        {
            ouvinte.Stop();
        }
        Task[] pendentes;
        lock (atendimentos) pendentes = [.. atendimentos, pipe];
        await Task.WhenAny(Task.WhenAll(pendentes), Task.Delay(2000));
        return FimDoServidor.Encerrado;
    }

    void Encerrar(string motivo)
    {
        log($"Encerrando: {motivo}.");
        fim.Cancel();
    }

    /// <summary>Fecha sozinho depois de `espera` se ninguém estiver conectado (só aberto pelo site).</summary>
    void AgendarSaida(TimeSpan espera, string motivo)
    {
        if (!cfg.SairSozinho) return;
        var minha = Interlocked.Increment(ref geracaoSaida);
        _ = Task.Delay(espera).ContinueWith(_ =>
        {
            lock (trava) if (minha != geracaoSaida || atual is not null) return;
            Encerrar(motivo);
        });
    }

    /// <summary>Abre a porta; null se já estiver em uso.</summary>
    TcpListener? Abrir()
    {
        var ouvinte = new TcpListener(IPAddress.Loopback, cfg.Porta);
        ouvinte.Server.ExclusiveAddressUse = true; // nenhum outro programa "divide" a porta conosco
        try
        {
            ouvinte.Start();
            return ouvinte;
        }
        catch (SocketException e) when (e.SocketErrorCode == SocketError.AddressAlreadyInUse)
        {
            return null;
        }
        catch (SocketException e) when (e.SocketErrorCode == SocketError.AccessDenied)
        {
            throw new PortaIndisponivel(cfg.Porta, "reservada pelo Windows (netsh int ipv4 show excludedportrange protocol=tcp)");
        }
    }

    /// <summary>Pipe só do usuário atual (CurrentUserOnly): outro auxiliar aberto pelo site entrega o código novo.</summary>
    async Task OuvirPipe(CancellationToken ct)
    {
        while (!ct.IsCancellationRequested)
        {
            try
            {
                await using var srv = new NamedPipeServerStream(NomePipe, PipeDirection.In, 1, PipeTransmissionMode.Byte,
                    PipeOptions.Asynchronous | PipeOptions.CurrentUserOnly);
                await srv.WaitForConnectionAsync(ct);
                var buf = new byte[64];
                using var prazo = CancellationTokenSource.CreateLinkedTokenSource(ct);
                prazo.CancelAfter(2000);
                var n = await srv.ReadAsync(buf, prazo.Token);
                var linha = Encoding.ASCII.GetString(buf, 0, n).Trim();
                if (!linha.StartsWith("token ", StringComparison.Ordinal) || !Codigo.Valido(linha[6..])) continue;
                lock (trava)
                {
                    token = linha[6..];
                    falhas = 0;
                }
                log("Código novo recebido (o site abriu o auxiliar de novo).");
                AgendarSaida(TimeSpan.FromSeconds(60), "ninguém conectou em 60 s");
            }
            catch (OperationCanceledException)
            {
                return;
            }
            catch (IOException)
            {
                // cliente sumiu no meio: espera o próximo
            }
        }
    }

    async Task<bool> EntregarCodigo(string codigo)
    {
        try
        {
            await using var c = new NamedPipeClientStream(".", NomePipe, PipeDirection.Out, PipeOptions.CurrentUserOnly);
            await c.ConnectAsync(1000);
            await c.WriteAsync(Encoding.ASCII.GetBytes($"token {codigo}\n"));
            await c.FlushAsync();
            return true;
        }
        catch (Exception e) when (e is IOException or TimeoutException or UnauthorizedAccessException)
        {
            return false;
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
            await Autorizar(ws, (IPEndPoint)tcp.Client.RemoteEndPoint!, ct);
        }
        catch (Exception e) when (e is IOException or WebSocketException or OperationCanceledException or SocketException)
        {
            // conexão caiu no meio: nada a fazer
        }
    }

    async Task Autorizar(WebSocket ws, IPEndPoint cliente, CancellationToken ct)
    {
        var texto = await ReceberTexto(ws, TimeSpan.FromSeconds(5), ct);
        if (texto is null)
        {
            await Fechar(ws, Fechamento.TEMPO_ESGOTADO, "sem ola em 5 s");
            return;
        }
        var ola = Ola.Ler(texto);
        if (ola is null)
        {
            await Enviar(ws, Json.Erro("mensagem_invalida"), ct);
            await Fechar(ws, Fechamento.MENSAGEM_INVALIDA, "mensagem_invalida");
            return;
        }
        if (ola.Versao != VERSAO)
        {
            await Enviar(ws, Json.Erro("versao_incompativel"), ct);
            await Fechar(ws, Fechamento.VERSAO, "versao_incompativel");
            return;
        }

        bool ok, trocou = false;
        lock (trava)
        {
            ok = Codigo.Confere(ola.Token, token);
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

        // Quem conectou? (só para excluir o navegador da captura; ver Rede.cs)
        var pidCliente = Rede.PidDoCliente(cliente, cfg.Porta);
        var sessao = new Sessao(ws, cfg, log, pidCliente, ola.ExcluirNavegador);
        Sessao? anterior;
        bool ocupado;
        lock (trava)
        {
            anterior = atual;
            // "substituir": false = conexão automática da página: não derruba quem está usando.
            ocupado = anterior is not null && !ola.Substituir;
            if (!ocupado)
            {
                atual = sessao;
                geracaoSaida++; // cancela uma saída automática agendada
            }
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
            bool vazio;
            lock (trava)
            {
                if (atual == sessao) atual = null;
                vazio = atual is null;
            }
            log("Site desconectado: a captura parou.");
            // Aberto à mão (sem --sair-sozinho nem pragas://): continua aberto para a próxima vez.
            if (sessao.PediuEncerrar && cfg.SairSozinho) Encerrar("o site pediu (parou de compartilhar)");
            else if (vazio) AgendarSaida(TimeSpan.FromSeconds(3), "o site desconectou");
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

/// <summary>A 1ª mensagem do site.</summary>
sealed record Ola(string Token, int Versao, bool Substituir, bool ExcluirNavegador)
{
    public static Ola? Ler(string texto)
    {
        try
        {
            using var doc = JsonDocument.Parse(texto);
            var r = doc.RootElement;
            if (r.ValueKind != JsonValueKind.Object) return null;
            if (!r.TryGetProperty("tipo", out var tipo) || tipo.ValueKind != JsonValueKind.String || tipo.GetString() != "ola") return null;
            if (!r.TryGetProperty("token", out var tk) || tk.ValueKind != JsonValueKind.String) return null;
            if (!r.TryGetProperty("versao", out var vs) || vs.ValueKind != JsonValueKind.Number || !vs.TryGetInt32(out var versao)) return null;
            // "substituir" é opcional (padrão: true); "excluir_navegador" é opcional (padrão: false).
            var substituir = !(r.TryGetProperty("substituir", out var sb) && sb.ValueKind == JsonValueKind.False);
            var navegador = r.TryGetProperty("excluir_navegador", out var en) && en.ValueKind == JsonValueKind.True;
            return new(tk.GetString()!, versao, substituir, navegador);
        }
        catch (JsonException)
        {
            return null;
        }
    }
}

/// <summary>Mensagens de texto do auxiliar (JSON escrito à mão: funciona com o trimming da publicação).</summary>
static class Json
{
    static string Objeto(Action<Utf8JsonWriter> campos)
    {
        using var ms = new MemoryStream();
        using (var w = new Utf8JsonWriter(ms))
        {
            w.WriteStartObject();
            campos(w);
            w.WriteEndObject();
        }
        return Encoding.UTF8.GetString(ms.ToArray());
    }

    public static string Erro(string codigo, string? detalhe = null) => Objeto(w =>
    {
        w.WriteString("tipo", "erro");
        w.WriteString("codigo", codigo);
        if (detalhe is not null) w.WriteString("detalhe", detalhe);
    });

    public static string Pronto() => Objeto(w =>
    {
        w.WriteString("tipo", "pronto");
        w.WriteNumber("versao", Servidor.VERSAO);
        w.WriteNumber("taxa", 48000);
        w.WriteNumber("canais", 2);
        w.WriteString("formato", "s16le");
        w.WriteString("app", Servidor.VersaoApp);
    });

    public static string Estado(string fonte, string? excluindo, int discords, string? navegador) => Objeto(w =>
    {
        w.WriteString("tipo", "estado");
        w.WriteString("fonte", fonte);
        if (excluindo is null) w.WriteNull("excluindo");
        else w.WriteString("excluindo", excluindo);
        w.WriteNumber("discords", discords);
        if (navegador is null) w.WriteNull("navegador");
        else w.WriteString("navegador", navegador);
    });
}

/// <summary>Uma conexão autorizada: captura, fila de áudio e envio.</summary>
sealed class Sessao(WebSocket ws, Config cfg, Action<string> log, uint? pidCliente, bool excluirNavegadorInicial)
{
    readonly CancellationTokenSource fim = new();
    /// <summary>Cerca de 0,5 s de áudio. Se o site parar de ler, descarta o mais antigo (nunca cresce sem limite).</summary>
    readonly Channel<byte[]> fila = Channel.CreateBounded<byte[]>(new BoundedChannelOptions(50)
    {
        FullMode = BoundedChannelFullMode.DropOldest, SingleReader = true,
    });
    readonly SemaphoreSlim vez = new(1, 1);
    int codigoFim = (int)WebSocketCloseStatus.NormalClosure;
    volatile bool excluirNavegador = excluirNavegadorInicial;
    volatile CancellationTokenSource? trocaAtual;

    /// <summary>O site mandou "encerrar" (parou de compartilhar).</summary>
    public bool PediuEncerrar { get; private set; }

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

    /// <summary>Mensagens do site depois do "ola": "encerrar" e "configurar". Termina no fechamento.</summary>
    async Task Receber()
    {
        var buf = new byte[1024];
        while (true)
        {
            var r = await ws.ReceiveAsync(buf.AsMemory(), CancellationToken.None);
            if (r.MessageType == WebSocketMessageType.Close) return;
            if (r.MessageType != WebSocketMessageType.Text || !r.EndOfMessage) continue;
            try
            {
                using var doc = JsonDocument.Parse(buf.AsMemory(0, r.Count));
                var raiz = doc.RootElement;
                if (raiz.ValueKind != JsonValueKind.Object || !raiz.TryGetProperty("tipo", out var tipo)) continue;
                switch (tipo.ValueKind == JsonValueKind.String ? tipo.GetString() : null)
                {
                    case "encerrar":
                        PediuEncerrar = true;
                        return;
                    case "configurar" when raiz.TryGetProperty("excluir_navegador", out var en) && en.ValueKind is JsonValueKind.True or JsonValueKind.False:
                        excluirNavegador = en.GetBoolean();
                        log(excluirNavegador ? "O site pediu para tirar o navegador da captura." : "O site pediu para manter o navegador na captura.");
                        trocaAtual?.Cancel(); // recomeça a captura com a regra nova
                        break;
                }
            }
            catch (Exception e) when (e is JsonException or ObjectDisposedException)
            {
                // ignora mensagem quebrada
            }
        }
    }

    /// <summary>O que excluir agora: Discords abertos e, se pedido, a raiz do navegador que conectou.</summary>
    (List<Processo> discords, Processo? navegador) Alvos(Dictionary<uint, Processo> processos) =>
        (Processos.Discords(processos), excluirNavegador && pidCliente is uint p ? Processos.RaizDe(processos, p) : null);

    static string Assinatura((List<Processo> discords, Processo? navegador) a) =>
        $"{string.Join(",", a.discords.Select(d => d.Pid))}|{a.navegador?.Pid}";

    /// <summary>
    /// Sem excluir o navegador: uma captura no modo EXCLUIR (o Discord). Excluindo o navegador também:
    /// mistura de capturas no modo INCLUIR (Mistura.cs). Recomeça quando o Discord abre ou fecha.
    /// </summary>
    void Capturar(CancellationToken t)
    {
        while (!t.IsCancellationRequested)
        {
            var processos = Processos.Listar();
            var alvos = Alvos(processos);
            var (discords, navegador) = alvos;
            using var troca = CancellationTokenSource.CreateLinkedTokenSource(t);
            trocaAtual = troca;
            _ = Vigiar(Assinatura(alvos), troca);
            try
            {
                if (cfg.Tom)
                {
                    _ = EnviarTexto(Json.Estado("tom", discords.FirstOrDefault()?.Nome, discords.Count, navegador?.Nome), t);
                    Captura.Tom(Entregar, troca.Token);
                }
                else if (navegador is not null)
                {
                    var excluidas = discords.Select(d => d.Pid).Append(navegador.Pid).ToHashSet();
                    log($"Capturando tudo, menos {string.Join(" e ", discords.Select(d => d.Nome).Append(navegador.Nome))} (mistura por app).");
                    _ = EnviarTexto(Json.Estado("wasapi", discords.FirstOrDefault()?.Nome, discords.Count, navegador.Nome), t);
                    Mistura.Rodar(excluidas, Entregar, log, troca.Token);
                }
                else
                {
                    var (discord, abertos) = Processos.Discord(processos);
                    // Sem Discord aberto, exclui o próprio auxiliar (que não toca nada): fica o som do PC inteiro.
                    var pid = discord?.Pid ?? (uint)Environment.ProcessId;
                    log(discord is null ? "Discord fechado: capturando todo o som do PC." : $"Capturando tudo, menos o {discord.Nome} (PID {discord.Pid}).");
                    if (abertos > 1) log($"Há {abertos} Discords abertos; só um é excluído (o que está com som).");
                    _ = EnviarTexto(Json.Estado("wasapi", discord?.Nome, abertos, null), t);
                    Captura.Transmitir(pid, Modo.Excluir, Entregar, troca.Token);
                }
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
                trocaAtual = null;
            }
        }
    }

    /// <summary>A cada 2 s, confere se o Discord (ou o navegador) mudou; se sim, cancela a captura atual.</summary>
    async Task Vigiar(string assinatura, CancellationTokenSource troca)
    {
        try
        {
            while (true)
            {
                await Task.Delay(2000, troca.Token);
                if (Assinatura(Alvos(Processos.Listar())) != assinatura)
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
