using System.Text;

namespace PragasAuxiliar;

static class Programa
{
    const string USO = """
        Uso:
          pragas-auxiliar [servir] [opções]            servidor local para o site (padrão)
            --porta N        porta em 127.0.0.1 (padrão 47913)
            --dev            aceita também o site local (http://localhost:8787)
            --origem URL     aceita mais um site (ex.: https://outro.workers.dev); pode repetir
            --token CODIGO   usa este código em vez de sortear um (testes e etapa 2)
            --tom            manda um tom de teste em vez do som do PC
        Diagnóstico (gravam um WAV nesta pasta):
          pragas-auxiliar listar                      apps com sessão de áudio
          pragas-auxiliar excluir [--pid N]           grava tudo MENOS o Discord (ou o PID dado)
          pragas-auxiliar incluir [--pid N]           grava SÓ o app escolhido
          Opção: --segundos N (padrão 20)
        """;

    [MTAThread]
    static int Main(string[] args)
    {
        Console.OutputEncoding = Encoding.UTF8;
        try
        {
            return args.Length == 0 || args[0].StartsWith("--") || args[0] == "servir" ? Servir(args) : Executar(args);
        }
        catch (FalhaApi e)
        {
            Explicar(e);
            return 1;
        }
    }

    static int Servir(string[] args)
    {
        var porta = Servidor.PORTA_PADRAO;
        string? token = null;
        bool dev = false, tom = false;
        var extras = new List<string>();
        for (var i = args.FirstOrDefault() == "servir" ? 1 : 0; i < args.Length; i++)
        {
            var valor = i + 1 < args.Length ? args[i + 1] : "";
            switch (args[i])
            {
                case "--dev": dev = true; break;
                case "--tom": tom = true; break;
                case "--porta" when int.TryParse(valor, out var p) && p is > 1024 and < 65536: porta = p; i++; break;
                case "--token" when Codigo.Valido(valor): token = valor; i++; break;
                case "--origem" when Handshake.OrigemValida(valor): extras.Add(valor); i++; break;
                default:
                    Console.WriteLine($"Opção inválida: {args[i]}\n\n{USO}");
                    return 2;
            }
        }
        var origens = new HashSet<string>(Handshake.ORIGENS_PRODUCAO, StringComparer.Ordinal);
        if (dev) origens.UnionWith(Handshake.ORIGENS_DEV);
        origens.UnionWith(extras);

        using var fim = new CancellationTokenSource();
        Console.CancelKeyPress += (_, e) =>
        {
            e.Cancel = true;
            fim.Cancel();
        };
        Console.WriteLine($"Pragas Telas: auxiliar de áudio (Windows {Versao()})");
        Console.WriteLine("Mande o som do PC, MENOS o Discord, para a sua transmissão. Ctrl+C fecha.");
        try
        {
            new Servidor(new Config(porta, token, origens, tom), Registrar).Rodar(fim.Token).GetAwaiter().GetResult();
        }
        catch (PortaIndisponivel e)
        {
            Console.WriteLine($"Não deu para abrir a porta {e.Porta}: {e.Message}.");
            return 1;
        }
        Console.WriteLine("Auxiliar fechado.");
        return 0;
    }

    static readonly object travaLog = new();

    static void Registrar(string texto)
    {
        lock (travaLog) Console.WriteLine(texto.Length == 0 ? "" : $"[{DateTime.Now:HH:mm:ss}] {texto}");
    }

    static int Executar(string[] args)
    {
        var comando = args.FirstOrDefault();
        uint? pid = null;
        var segundos = 20;
        for (var i = 1; i < args.Length; i += 2)
        {
            var valor = i + 1 < args.Length ? args[i + 1] : "";
            if (args[i] == "--pid" && uint.TryParse(valor, out var p) && p > 0) pid = p;
            else if (args[i] == "--segundos" && int.TryParse(valor, out var s) && s is > 0 and <= 600) segundos = s;
            else comando = null;
        }
        if (comando is not ("listar" or "excluir" or "incluir"))
        {
            Console.WriteLine(USO);
            return 2;
        }

        Console.WriteLine($"Windows {Versao()}");
        var processos = Processos.Listar();
        if (comando == "listar")
        {
            Mostrar(Sessoes.Listar(processos));
            return 0;
        }

        var modo = comando == "excluir" ? Modo.Excluir : Modo.Incluir;
        pid ??= modo == Modo.Excluir ? AcharDiscord(processos) : Escolher(processos);
        if (pid is null) return 2;
        if (!processos.TryGetValue(pid.Value, out var alvo))
        {
            Console.WriteLine($"Não há processo com o PID {pid}.");
            return 2;
        }

        var arvore = Processos.Arvore(processos, alvo.Pid);
        var diretos = processos.Values.Count(x => x.PidPai == alvo.Pid && x.Pid != alvo.Pid && arvore.Contains(x.Pid));
        var netos = arvore.Count - 1 - diretos;
        Console.WriteLine($"{(modo == Modo.Excluir ? "EXCLUIR" : "INCLUIR SÓ")}: {alvo.Nome}, PID {alvo.Pid}, cobrindo {diretos} processo(s) filho(s).");
        // Medido neste Windows 10 (19045): o Windows cobre o alvo e os filhos diretos, mas não os netos.
        if (netos > 0) Console.WriteLine($"ATENÇÃO: há {netos} processo(s) neto(s) ou mais distantes. Neste build o Windows NÃO os cobre: o som deles fica {(modo == Modo.Excluir ? "NA" : "FORA DA")} captura.");
        var arquivo = Path.Combine(PastaPrototipo(), $"{comando}-{DateTime.Now:yyyyMMdd-HHmmss}-{Environment.ProcessId}.wav");
        Captura.Rodar(alvo.Pid, alvo.Nome, modo, segundos, arquivo);
        return 0;
    }

    static uint? AcharDiscord(Dictionary<uint, Processo> processos)
    {
        var raizes = Processos.Raizes(processos, "Discord.exe");
        if (raizes.Count == 1) return raizes[0].Pid;
        if (raizes.Count == 0) Console.WriteLine("Discord.exe não está aberto. Abra o programa ou use --pid N.");
        else Console.WriteLine($"Há mais de um Discord aberto (PIDs {string.Join(", ", raizes.Select(r => r.Pid))}). Escolha com --pid N.");
        return null;
    }

    static uint? Escolher(Dictionary<uint, Processo> processos)
    {
        var sessoes = Sessoes.Listar(processos);
        Mostrar(sessoes);
        if (sessoes.Count == 0) return null;
        Console.Write("Número do app: ");
        if (int.TryParse(Console.ReadLine(), out var n) && n >= 1 && n <= sessoes.Count) return sessoes[n - 1].Pid;
        Console.WriteLine("Escolha inválida.");
        return null;
    }

    static void Mostrar(List<SessaoAudio> sessoes)
    {
        if (sessoes.Count == 0) Console.WriteLine("Nenhum app com sessão de áudio. Dê play em algo e tente de novo.");
        for (var i = 0; i < sessoes.Count; i++)
            Console.WriteLine($"  {i + 1}. {sessoes[i].Nome} (PID {sessoes[i].Pid}) - {(sessoes[i].Ativa ? "ATIVA" : "parada")}");
    }

    /// <summary>A pasta do .csproj, subindo a partir do executável; senão, a pasta atual.</summary>
    static string PastaPrototipo()
    {
        for (var d = new DirectoryInfo(AppContext.BaseDirectory); d != null; d = d.Parent)
            if (File.Exists(Path.Combine(d.FullName, "pragas-auxiliar.csproj"))) return d.FullName;
        return Environment.CurrentDirectory;
    }

    static string Versao()
    {
        var v = Nativo.VersaoWindows();
        return $"{v.Maior}.{v.Menor}, build {v.Build} (RtlGetVersion)";
    }

    static void Explicar(FalhaApi e)
    {
        var build = Nativo.VersaoWindows().Build;
        Console.WriteLine($"\nFALHOU em: {e.Etapa}\nHRESULT:   0x{e.Hr:X8}\nWindows:   {Versao()}");
        var causa = unchecked((uint)e.Hr) switch
        {
            0x80070057 => "parâmetro recusado (E_INVALIDARG): modo de loopback por processo desconhecido neste build, ou PID inválido.",
            0x80070002 or 0x80070490 => "o dispositivo virtual de loopback por processo não existe neste build.",
            0x80004001 => "função não implementada neste build (E_NOTIMPL).",
            0x80004002 => "interface não suportada (E_NOINTERFACE).",
            0x8000000E => "chamada ilegal: o objeto de retorno não é ágil (erro do protótipo, não do Windows).",
            0x80070005 => "acesso negado.",
            0x88890008 => "formato de áudio recusado (AUDCLNT_E_UNSUPPORTED_FORMAT).",
            0x88890004 => "o dispositivo de áudio foi desligado ou trocado durante a captura.",
            0x88890010 => "o serviço de Áudio do Windows não está rodando.",
            0x800705B4 => "o Windows não respondeu ao pedido de ativação.",
            _ => "código não previsto; procure o HRESULT na documentação do WASAPI.",
        };
        Console.WriteLine($"Causa provável: {causa}");
        if (build < 20348) Console.WriteLine($"Lembrete: a Microsoft documenta esta API a partir do build 20348, e este é o {build}.");
    }
}
