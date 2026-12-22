// Captura "tudo menos o Discord E menos o navegador".
//
// O loopback por processo do Windows exclui UMA árvore só (AUDIOCLIENT_PROCESS_LOOPBACK_PARAMS tem
// um único PID). Para excluir duas, fazemos o contrário: uma captura no modo INCLUIR para cada app que
// tem sessão de áudio (menos os excluídos) e somamos tudo aqui.
// - A lista de apps é revista a cada segundo: o som de um app que acabou de abrir entra em até ~1 s.
// - Cada captura chega no relógio da placa de som; o misturador anda no relógio do PC, com uma fila
//   curta por app (30 ms antes de começar; acima de 200 ms descarta o excesso).
using System.Diagnostics;
using System.Runtime.InteropServices;

namespace PragasAuxiliar;

/// <summary>Soma de várias fontes PCM s16 estéreo. Lógica pura (autoteste em `testar-mixador`).</summary>
sealed class Mixador
{
    public const int PREBUFFER = 1440;  // 30 ms em quadros
    public const int MAXIMO = 9600;     // 200 ms
    const int CAP = 48000 * 2;          // 1 s em amostras (estéreo)

    sealed class Fila
    {
        public readonly short[] Dados = new short[CAP];
        public int Inicio, Qtd; // em amostras
        public bool Tocando;
    }

    readonly Dictionary<uint, Fila> filas = [];
    readonly object trava = new();

    public int Fontes
    {
        get { lock (trava) return filas.Count; }
    }

    public void Escrever(uint fonte, ReadOnlySpan<byte> pcm)
    {
        var amostras = MemoryMarshal.Cast<byte, short>(pcm);
        lock (trava)
        {
            if (!filas.TryGetValue(fonte, out var f)) filas[fonte] = f = new Fila();
            foreach (var a in amostras)
            {
                if (f.Qtd == CAP)
                {
                    f.Inicio = (f.Inicio + 1) % CAP;
                    f.Qtd--;
                }
                f.Dados[(f.Inicio + f.Qtd) % CAP] = a;
                f.Qtd++;
            }
            if (f.Qtd > MAXIMO * 2)
            {
                // Atrasou demais (o PC travou): fica só com o começo da fila.
                var descartar = f.Qtd - PREBUFFER * 2;
                f.Inicio = (f.Inicio + descartar) % CAP;
                f.Qtd -= descartar;
            }
        }
    }

    public void Remover(uint fonte)
    {
        lock (trava) filas.Remove(fonte);
    }

    /// <summary>`quadros` quadros da soma de todas as fontes (com saturação), em bytes s16le.</summary>
    public byte[] Misturar(int quadros)
    {
        var soma = new int[quadros * 2];
        lock (trava)
        {
            foreach (var f in filas.Values)
            {
                if (!f.Tocando && f.Qtd >= PREBUFFER * 2) f.Tocando = true;
                if (!f.Tocando) continue;
                var n = Math.Min(f.Qtd, soma.Length);
                for (var i = 0; i < n; i++) soma[i] += f.Dados[(f.Inicio + i) % CAP];
                f.Inicio = (f.Inicio + n) % CAP;
                f.Qtd -= n;
                if (n < soma.Length) f.Tocando = false; // faltou: junta de novo antes de voltar
            }
        }
        var saida = new byte[soma.Length * 2];
        var s = MemoryMarshal.Cast<byte, short>(saida.AsSpan());
        for (var i = 0; i < soma.Length; i++) s[i] = (short)Math.Clamp(soma[i], short.MinValue, short.MaxValue);
        return saida;
    }

    /// <summary>Autoteste (sem pacotes de teste em C#): `pragas-auxiliar testar-mixador`, chamado pelo vitest.</summary>
    public static List<string> Autoteste()
    {
        var falhas = new List<string>();
        void Conferir(bool ok, string texto)
        {
            if (!ok) falhas.Add(texto);
        }
        static byte[] Pcm(int quadros, short valor)
        {
            var b = new byte[quadros * 4];
            MemoryMarshal.Cast<byte, short>(b.AsSpan()).Fill(valor);
            return b;
        }
        static short[] Amostras(byte[] b) => MemoryMarshal.Cast<byte, short>(b.AsSpan()).ToArray();

        var m = new Mixador();
        m.Escrever(1, Pcm(PREBUFFER - 10, 100));
        Conferir(Amostras(m.Misturar(480)).All(a => a == 0), "antes de juntar 30 ms, a fonte fica em silêncio");
        m.Escrever(1, Pcm(1000, 100));
        Conferir(Amostras(m.Misturar(480)).All(a => a == 100), "uma fonte passa sem mudar");
        m.Escrever(2, Pcm(PREBUFFER, 250));
        var dois = Amostras(m.Misturar(480));
        Conferir(dois.All(a => a == 350), $"duas fontes somam (veio {dois[0]})");
        var sat = new Mixador();
        sat.Escrever(1, Pcm(PREBUFFER, 30000));
        sat.Escrever(2, Pcm(PREBUFFER, 30000));
        Conferir(Amostras(sat.Misturar(480)).All(a => a == short.MaxValue), "a soma satura em vez de estourar");
        var falta = new Mixador();
        falta.Escrever(1, Pcm(PREBUFFER, 100));
        var parcial = Amostras(falta.Misturar(PREBUFFER + 480));
        Conferir(parcial[0] == 100 && parcial[^1] == 0, "faltou áudio: completa com silêncio");
        falta.Escrever(1, Pcm(100, 100));
        Conferir(Amostras(falta.Misturar(48)).All(a => a == 0), "depois de faltar, junta 30 ms de novo");
        var excesso = new Mixador();
        excesso.Escrever(1, Pcm(MAXIMO + 100, 7));
        excesso.Misturar(1);
        Conferir(excesso.filas[1].Qtd / 2 < PREBUFFER, "acima de 200 ms descarta o excesso");
        m.Remover(1);
        m.Remover(2);
        Conferir(m.Fontes == 0, "remover a fonte");
        return falhas;
    }
}

static class Mistura
{
    /// <summary>
    /// Mistura todos os apps com som, menos as árvores de `excluidas` (raízes) e o próprio auxiliar.
    /// Bloqueia até `parar`.
    /// </summary>
    public static void Rodar(IReadOnlySet<uint> excluidas, Action<byte[]> entregar, Action<string> log, CancellationToken parar)
    {
        var mix = new Mixador();
        var fontes = new Dictionary<uint, (Thread fio, CancellationTokenSource fim)>();
        var recusadas = new Dictionary<uint, DateTime>();
        var eu = (uint)Environment.ProcessId;
        var relogio = Stopwatch.StartNew();
        long enviados = 0;
        var proximaVarredura = TimeSpan.Zero;
        try
        {
            while (!parar.IsCancellationRequested)
            {
                if (relogio.Elapsed >= proximaVarredura)
                {
                    proximaVarredura = relogio.Elapsed + TimeSpan.FromSeconds(1);
                    Varrer();
                }
                parar.WaitHandle.WaitOne(5);
                var devidos = (long)(relogio.Elapsed.TotalSeconds * 48000) - enviados;
                if (devidos < 240) continue;
                entregar(mix.Misturar((int)devidos));
                enviados += devidos;
            }
        }
        finally
        {
            foreach (var (fio, fim) in fontes.Values) fim.Cancel();
            foreach (var (fio, fim) in fontes.Values)
            {
                fio.Join(2000);
                fim.Dispose();
            }
        }

        void Varrer()
        {
            var processos = Processos.Listar();
            var alvos = new HashSet<uint>();
            foreach (var s in Sessoes.Listar(processos))
            {
                var raiz = Processos.RaizDe(processos, s.Pid);
                if (raiz is null || raiz.Pid == eu || excluidas.Contains(raiz.Pid)) continue;
                alvos.Add(raiz.Pid);
            }
            foreach (var pid in alvos)
            {
                if (fontes.ContainsKey(pid)) continue;
                lock (recusadas)
                    if (recusadas.TryGetValue(pid, out var quando) && DateTime.UtcNow - quando < TimeSpan.FromSeconds(30)) continue;
                var nome = processos[pid].Nome;
                var fim = CancellationTokenSource.CreateLinkedTokenSource(parar);
                var fio = new Thread(() =>
                {
                    try
                    {
                        Captura.Transmitir(pid, Modo.Incluir, p => mix.Escrever(pid, p), fim.Token);
                    }
                    catch (FalhaApi e)
                    {
                        log($"Não deu para capturar {nome} (PID {pid}): {e.Etapa}, 0x{e.Hr:X8}.");
                        lock (recusadas) recusadas[pid] = DateTime.UtcNow;
                    }
                    finally
                    {
                        mix.Remover(pid);
                    }
                }) { IsBackground = true, Name = $"captura {nome}" };
                fontes[pid] = (fio, fim);
                fio.Start();
            }
            // Processo fechou (ou a captura falhou): solta a fonte.
            foreach (var (pid, (fio, fim)) in fontes.ToList())
            {
                if (processos.ContainsKey(pid) && fio.IsAlive) continue;
                fim.Cancel();
                fontes.Remove(pid);
                mix.Remover(pid);
            }
        }
    }
}
