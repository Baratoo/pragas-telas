// Loopback por processo (baseado no exemplo ApplicationLoopback da Microsoft). Nunca toca o áudio.
using System.Diagnostics;
using System.Runtime.InteropServices;

namespace PragasAuxiliar;

enum Modo { Incluir = 0, Excluir = 1 }

sealed class AoAtivar : IActivateAudioInterfaceCompletionHandler, IAgileObject
{
    public readonly ManualResetEventSlim Pronto = new();
    public int Hr = unchecked((int)0x8000FFFF); // E_UNEXPECTED até a resposta chegar
    public object? Interface;

    public void ActivateCompleted(IActivateAudioInterfaceAsyncOperation operacao)
    {
        try
        {
            var hr = operacao.GetActivateResult(out var resultado, out Interface);
            Hr = hr < 0 ? hr : resultado;
        }
        catch (Exception e)
        {
            Hr = e.HResult;
        }
        Pronto.Set();
    }
}

static class Captura
{
    const uint TAXA = 48000;
    const int BYTES_POR_QUADRO = 4; // 16 bits, estéreo
    const uint FLAGS = 0x00020000 /* LOOPBACK */ | 0x00040000 /* EVENTCALLBACK */ | 0x80000000 /* AUTOCONVERTPCM */;
    /// <summary>Pico do medidor acima do qual dizemos que o app estava tocando (cerca de -60 dB).</summary>
    const float PICO_AUDIVEL = 0.001f;

    /// <summary>O Windows soma um ruído de ±1 ao converter para 16 bits (-90 dB): até aí é silêncio.</summary>
    const int RUIDO = 1;

    static IAudioClient Ativar(uint pid, Modo modo)
    {
        var parametros = new ParametrosAtivacao { TipoAtivacao = 1, PidAlvo = pid, Modo = (int)modo };
        var tamanho = Marshal.SizeOf<ParametrosAtivacao>();
        var blob = Marshal.AllocHGlobal(tamanho);
        var variante = Marshal.AllocHGlobal(Marshal.SizeOf<PropVariantBlob>());
        Marshal.StructureToPtr(parametros, blob, false);
        Marshal.StructureToPtr(new PropVariantBlob { Vt = 65 /* VT_BLOB */, Tamanho = (uint)tamanho, Dados = blob }, variante, false);

        var aoAtivar = new AoAtivar();
        var iid = typeof(IAudioClient).GUID;
        var hr = Nativo.ActivateAudioInterfaceAsync(Nativo.DispositivoLoopback, ref iid, variante, aoAtivar, out var operacao);
        if (hr >= 0 && !aoAtivar.Pronto.Wait(TimeSpan.FromSeconds(10)))
            throw new FalhaApi("Ativação sem resposta em 10 s", unchecked((int)0x800705B4)); // memória não liberada: ainda pode ser lida
        GC.KeepAlive(operacao);
        Marshal.FreeHGlobal(variante);
        Marshal.FreeHGlobal(blob);
        FalhaApi.Conferir(hr, "ActivateAudioInterfaceAsync");
        FalhaApi.Conferir(aoAtivar.Hr, "Resultado da ativação (GetActivateResult)");
        return (IAudioClient)aoAtivar.Interface!;
    }

    /// <summary>Ativa e inicializa o cliente de captura (PCM 16 bits estéreo 48 kHz) com evento.</summary>
    static (IAudioClient cliente, IAudioCaptureClient leitor) Abrir(uint pid, Modo modo, AutoResetEvent evento)
    {
        var cliente = Ativar(pid, modo);
        var formato = new WaveFormatEx
        {
            Tag = 1, Canais = 2, AmostrasPorSegundo = TAXA, BitsPorAmostra = 16,
            AlinhamentoBloco = BYTES_POR_QUADRO, BytesPorSegundo = TAXA * BYTES_POR_QUADRO,
        };
        FalhaApi.Conferir(cliente.Initialize(0 /* SHARED */, FLAGS, 0, 0, ref formato, IntPtr.Zero), "IAudioClient.Initialize");
        FalhaApi.Conferir(cliente.SetEventHandle(evento.SafeWaitHandle.DangerousGetHandle()), "SetEventHandle");
        var iid = typeof(IAudioCaptureClient).GUID;
        FalhaApi.Conferir(cliente.GetService(ref iid, out var servico), "GetService(IAudioCaptureClient)");
        return (cliente, (IAudioCaptureClient)servico!);
    }

    /// <summary>
    /// Captura contínua para o site: entrega pacotes PCM s16le estéreo de 48 kHz até `parar`.
    /// Sem ninguém tocando, o Windows não manda pacotes: preenche o buraco com silêncio, para o
    /// relógio do site seguir estável. Só preenche durante a falta de dados (nunca no meio do som).
    /// </summary>
    public static void Transmitir(uint pid, Modo modo, Action<byte[]> entregar, CancellationToken parar)
    {
        using var evento = new AutoResetEvent(false);
        var (cliente, leitor) = Abrir(pid, modo, evento);
        try
        {
            FalhaApi.Conferir(cliente.Start(), "IAudioClient.Start");
            var relogio = Stopwatch.StartNew();
            var fimDosDados = TimeSpan.Zero;
            while (!parar.IsCancellationRequested)
            {
                evento.WaitOne(10);
                var recebeu = false;
                while (true)
                {
                    FalhaApi.Conferir(leitor.GetNextPacketSize(out var pendentes), "GetNextPacketSize");
                    if (pendentes == 0) break;
                    FalhaApi.Conferir(leitor.GetBuffer(out var dados, out var quadros, out var flags, out _, out _), "GetBuffer");
                    var pacote = new byte[(int)quadros * BYTES_POR_QUADRO];
                    if ((flags & 2 /* AUDCLNT_BUFFERFLAGS_SILENT */) == 0) Marshal.Copy(dados, pacote, 0, pacote.Length);
                    FalhaApi.Conferir(leitor.ReleaseBuffer(quadros), "ReleaseBuffer");
                    entregar(pacote);
                    recebeu = true;
                }
                var agora = relogio.Elapsed;
                if (recebeu) fimDosDados = agora;
                else if (agora - fimDosDados > TimeSpan.FromMilliseconds(30))
                {
                    var quadros = (int)((agora - fimDosDados).TotalSeconds * TAXA);
                    entregar(new byte[quadros * BYTES_POR_QUADRO]);
                    fimDosDados += TimeSpan.FromSeconds(quadros / (double)TAXA);
                }
            }
        }
        finally
        {
            cliente.Stop();
            Marshal.ReleaseComObject(leitor);
            Marshal.ReleaseComObject(cliente);
        }
    }

    /// <summary>Tom de teste (440 Hz, -20 dB, alternando os canais a cada segundo), sem WASAPI. Para testes.</summary>
    public static void Tom(Action<byte[]> entregar, CancellationToken parar)
    {
        var relogio = Stopwatch.StartNew();
        long enviados = 0;
        while (!parar.IsCancellationRequested)
        {
            Thread.Sleep(10);
            var devidos = (long)(relogio.Elapsed.TotalSeconds * TAXA);
            var n = (int)(devidos - enviados);
            if (n <= 0) continue;
            var pacote = new byte[n * BYTES_POR_QUADRO];
            var amostras = MemoryMarshal.Cast<byte, short>(pacote.AsSpan());
            for (var i = 0; i < n; i++)
            {
                var t = enviados + i;
                var valor = (short)(Math.Sin(2 * Math.PI * 440 * t / TAXA) * 3277);
                var esquerdo = t / TAXA % 2 == 0;
                amostras[2 * i] = esquerdo ? valor : (short)0;
                amostras[2 * i + 1] = esquerdo ? (short)0 : valor;
            }
            enviados += n;
            entregar(pacote);
        }
    }

    public static void Rodar(uint pidAlvo, string nomeAlvo, Modo modo, int segundos, string arquivo)
    {
        using var evento = new AutoResetEvent(false);
        var (cliente, leitor) = Abrir(pidAlvo, modo, evento);

        using var wav = new EscritorWav(arquivo, TAXA);
        var cancelado = false;
        Console.CancelKeyPress += (_, e) => { e.Cancel = true; cancelado = true; };

        FalhaApi.Conferir(cliente.Start(), "IAudioClient.Start");
        Console.WriteLine($"API ativada. Capturando {segundos} s (Ctrl+C para antes)...\n");
        Console.WriteLine($"  seg |  CAPTURADO (RMS)       | medidor do Windows: {nomeAlvo}");
        Console.WriteLine("  ----+------------------------+-------------------------------");

        var relogio = Stopwatch.StartNew();
        var proximoMedidor = TimeSpan.Zero;
        double soma = 0;
        long amostras = 0, naoZero = 0;
        int maxTotal = 0, segComSom = 0, segAlvo = 0, segAlvoCapturaZero = 0;
        float picoAlvo = 0;
        var buffer = Array.Empty<byte>();

        for (var seg = 1; seg <= segundos && !cancelado;)
        {
            evento.WaitOne(50);
            while (true)
            {
                FalhaApi.Conferir(leitor.GetNextPacketSize(out var pendentes), "GetNextPacketSize");
                if (pendentes == 0) break;
                FalhaApi.Conferir(leitor.GetBuffer(out var dados, out var quadros, out var flags, out _, out _), "GetBuffer");
                var bytes = (int)quadros * BYTES_POR_QUADRO;
                if (buffer.Length < bytes) buffer = new byte[bytes];
                if ((flags & 2 /* AUDCLNT_BUFFERFLAGS_SILENT */) != 0) Array.Clear(buffer, 0, bytes);
                else Marshal.Copy(dados, buffer, 0, bytes);
                FalhaApi.Conferir(leitor.ReleaseBuffer(quadros), "ReleaseBuffer");

                wav.Escrever(buffer.AsSpan(0, bytes));
                foreach (var a in MemoryMarshal.Cast<byte, short>(buffer.AsSpan(0, bytes)))
                {
                    soma += (double)a * a;
                    if (Math.Abs((int)a) > RUIDO) naoZero++;
                    maxTotal = Math.Max(maxTotal, Math.Abs((int)a));
                }
                amostras += quadros * 2;
            }

            // Prova independente: o alvo estava mesmo tocando neste segundo?
            if (relogio.Elapsed >= proximoMedidor)
            {
                proximoMedidor = relogio.Elapsed + TimeSpan.FromMilliseconds(150);
                var processos = Processos.Listar();
                var arvore = Processos.Arvore(processos, pidAlvo);
                foreach (var s in Sessoes.Listar(processos))
                    if (arvore.Contains(s.Pid)) picoAlvo = Math.Max(picoAlvo, s.Pico);
            }

            if (relogio.Elapsed.TotalSeconds < seg) continue;
            // Sem ninguém tocando, o Windows pode não mandar pacotes: completa com silêncio.
            wav.CompletarAte((long)(relogio.Elapsed.TotalSeconds * TAXA), folga: TAXA / 10);

            var alvoTocou = picoAlvo > PICO_AUDIVEL;
            if (naoZero > 0) segComSom++;
            if (alvoTocou) segAlvo++;
            if (alvoTocou && naoZero == 0) segAlvoCapturaZero++;
            var captura = amostras == 0 ? "ZERO (sem pacotes)" : naoZero == 0 ? "ZERO" : Nivel(Math.Sqrt(soma / amostras) / 32768);
            Console.WriteLine($"  {seg,3} | {captura,-22} | {(alvoTocou ? "tocando, pico " + Db(picoAlvo) : "em silêncio")}");
            (soma, amostras, naoZero, picoAlvo) = (0, 0, 0, 0);
            seg++;
        }
        cliente.Stop();

        Console.WriteLine($"\nResumo: som capturado em {segComSom} s; pico máximo {(maxTotal <= RUIDO ? "ZERO" : Db(maxTotal / 32768.0))}.");
        Console.WriteLine($"{nomeAlvo} tocou em {segAlvo} s, segundo o medidor do Windows.");
        if (modo == Modo.Excluir)
        {
            if (segAlvo == 0)
                Console.WriteLine($"ATENÇÃO: {nomeAlvo} não tocou nada: este teste NÃO prova a exclusão.");
            else
                Console.WriteLine($"Em {segAlvoCapturaZero} desses {segAlvo} s a captura ficou em ZERO." +
                    (segAlvoCapturaZero < segAlvo ? " Nos outros havia algum som: de outro app ou vazamento. Ouça o WAV." : ""));
        }
        Console.WriteLine($"WAV: {arquivo}");
    }

    static string Db(double valor) => $"{20 * Math.Log10(valor):0.0} dB";

    static string Nivel(double rms)
    {
        var db = 20 * Math.Log10(rms);
        return $"{db,6:0.0} dB {new string('#', Math.Clamp((int)((db + 72) / 6), 0, 11))}";
    }
}

/// <summary>WAV PCM 16 bits estéreo. O cabeçalho é corrigido ao fechar.</summary>
sealed class EscritorWav : IDisposable
{
    readonly BinaryWriter w;
    long bytes;

    public EscritorWav(string arquivo, uint taxa)
    {
        w = new BinaryWriter(File.Create(arquivo));
        w.Write("RIFF"u8); w.Write(0); w.Write("WAVE"u8);
        w.Write("fmt "u8); w.Write(16); w.Write((short)1); w.Write((short)2); w.Write(taxa); w.Write(taxa * 4); w.Write((short)4); w.Write((short)16);
        w.Write("data"u8); w.Write(0);
    }

    public void Escrever(ReadOnlySpan<byte> dados)
    {
        w.Write(dados);
        bytes += dados.Length;
    }

    public void CompletarAte(long quadros, long folga)
    {
        var faltam = quadros - bytes / 4;
        if (faltam > folga) Escrever(new byte[faltam * 4]);
    }

    public void Dispose()
    {
        w.Seek(4, SeekOrigin.Begin); w.Write((uint)(bytes + 36));
        w.Seek(40, SeekOrigin.Begin); w.Write((uint)bytes);
        w.Dispose();
    }
}
