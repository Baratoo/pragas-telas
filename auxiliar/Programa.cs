using System.Runtime.InteropServices;
using System.Text;

namespace PragasAuxiliar;

static class Programa
{
    const string USO = """
        Uso:
          pragas-auxiliar [servir] [opções]            servidor local para o site, com código na tela
            --porta N        porta em 127.0.0.1 (padrão 47913)
            --dev            aceita também o site local (http://localhost:8787)
            --origem URL     aceita mais um site (ex.: https://outro.workers.dev); pode repetir
            --token CODIGO   usa este código em vez de sortear um
            --tom            manda um tom de teste em vez do som do PC
            --sair-sozinho   fecha quando o site desconecta (como quando o site abre o auxiliar)
          pragas-auxiliar [opções] pragas://iniciar?token=CODIGO
                             como o site abre o auxiliar: usa o código da URL e fecha sozinho.
                             Da URL só o código é lido; opções só ANTES dela.
          pragas-auxiliar                             (duplo clique) instala em %LOCALAPPDATA%\Pragas-Telas
          pragas-auxiliar instalar [--dev]            o mesmo, pelo terminal
          pragas-auxiliar desinstalar                 tira o registro e apaga a pasta
          pragas-auxiliar atualizar [--atualizar-de URL]   confere e baixa a versão nova agora
          pragas-auxiliar registrar [--dev]           registra pragas:// para este usuário (sem administrador)
          pragas-auxiliar desregistrar                tira o registro
          Opções gerais: --pasta-instalacao DIR (testes), --silencioso (sem janelas de aviso)
        Diagnóstico (gravam um WAV nesta pasta):
          pragas-auxiliar listar                      apps com sessão de áudio
          pragas-auxiliar excluir [--pid N]           grava tudo MENOS o Discord (ou o PID dado)
          pragas-auxiliar incluir [--pid N]           grava SÓ o app escolhido
          Opção: --segundos N (padrão 20)
          pragas-auxiliar testar-mixador              autoteste da mistura
        """;

    [DllImport("kernel32.dll")]
    static extern bool AttachConsole(int pid);

    [DllImport("kernel32.dll")]
    static extern IntPtr GetStdHandle(int qual);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern int MessageBoxW(IntPtr janela, string texto, string titulo, uint tipo);

    const uint MB_ICONINFORMATION = 0x40, MB_ICONERROR = 0x10;

    /// <summary>--silencioso: sem caixas de aviso (testes e terminal).</summary>
    static bool silencioso;

    /// <summary>Aviso para quem deu duplo clique (não há console): uma caixa do Windows. Sempre vai para o log também.</summary>
    static void Avisar(string texto, bool erro = false)
    {
        Diario.Escrever(texto.ReplaceLineEndings(" "));
        if (!silencioso) MessageBoxW(IntPtr.Zero, texto, "Pragas Telas: auxiliar de áudio", erro ? MB_ICONERROR : MB_ICONINFORMATION);
    }

    [MTAThread]
    static int Main(string[] args)
    {
        args = OpcoesGerais(args);
        // Programa de janela (WinExe): aberto pelo site, não aparece janela nenhuma. Num terminal,
        // usa o console de quem chamou; com a saída redirecionada (testes, `| Out-Host`), escreve nela.
        if (GetStdHandle(-11 /* STD_OUTPUT_HANDLE */) == IntPtr.Zero) AttachConsole(-1 /* ATTACH_PARENT_PROCESS */);
        try
        {
            Console.OutputEncoding = Encoding.UTF8;
        }
        catch (IOException)
        {
            // Sem console (saída redirecionada num programa de janela): escreve UTF-8 direto na saída.
            Console.SetOut(new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false)) { AutoFlush = true });
        }
        try
        {
            return args.FirstOrDefault() switch
            {
                null => Instalar([]), // duplo clique no arquivo baixado
                "instalar" => Instalar(args),
                "desinstalar" => Desinstalar(args),
                "atualizar" => AtualizarAgora(args),
                "listar" or "excluir" or "incluir" => Executar(args),
                "registrar" => Registrar(args),
                "desregistrar" => Desregistrar(args),
                "testar-mixador" => TestarMixador(),
                _ => Servir(args),
            };
        }
        catch (FalhaApi e)
        {
            Explicar(e);
            return 1;
        }
    }

    /// <summary>
    /// Lê o código de `pragas://iniciar?token=X` (o navegador pode pôr uma barra antes do "?").
    /// Nada mais da URL é usado: uma página qualquer pode abrir pragas://, então ela nunca escolhe
    /// opções (como sites autorizados); sem o Origin do nosso site, o código não serve para nada.
    /// </summary>
    public static string? CodigoDaUrl(string url)
    {
        if (!Uri.TryCreate(url, UriKind.Absolute, out var u) || u.Scheme != Instalacao.ESQUEMA || u.Host != "iniciar") return null;
        if (u.AbsolutePath is not ("" or "/")) return null;
        foreach (var par in u.Query.TrimStart('?').Split('&'))
            if (par.StartsWith("token=", StringComparison.Ordinal) && Codigo.Valido(par[6..])) return par[6..];
        return null;
    }

    /// <summary>Tira das opções as que valem para qualquer comando (--pasta-instalacao, --silencioso).</summary>
    static string[] OpcoesGerais(string[] args)
    {
        var resto = new List<string>();
        for (var i = 0; i < args.Length; i++)
        {
            if (args[i] == "--silencioso") silencioso = true;
            else if (args[i] == "--pasta-instalacao" && i + 1 < args.Length && Path.IsPathFullyQualified(args[i + 1])) Instalacao.Pasta = args[++i];
            else resto.Add(args[i]);
        }
        return [.. resto];
    }

    static int Instalar(string[] args)
    {
        Diario.Abrir();
        try
        {
            Instalacao.Instalar(Tem(args, "--dev"), Esquema(args));
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            Avisar($"Não deu para instalar em {Instalacao.Pasta}:\n{e.Message}\n\nSe o site estiver transmitindo com o auxiliar, pare e tente de novo.", erro: true);
            return 1;
        }
        Diario.Escrever($"Instalado em {Instalacao.ExeInstalado} (versão {Atualizacao.Atual.ToString(3)}); pragas:// registrado.");
        Avisar("""
            Pronto! O auxiliar de áudio do Pragas Telas está instalado.

            Volte ao site, escolha "Áudio: Auxiliar (sem Discord)" e clique em "Abrir o auxiliar".
            Na primeira vez, o navegador pergunta se pode abrir o Pragas Telas: confirme.

            Daqui em diante, ele abre e fecha sozinho junto com o seu compartilhamento.
            Pode apagar o arquivo que você baixou.
            """);
        return 0;
    }

    static int Desinstalar(string[] args)
    {
        Diario.Abrir();
        try
        {
            Instalacao.Desinstalar(Esquema(args));
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            Avisar($"Não deu para desinstalar: {e.Message}", erro: true);
            return 1;
        }
        Console.WriteLine($"Desinstalado: pragas:// removido e {Instalacao.Pasta} apagada.");
        if (!silencioso) MessageBoxW(IntPtr.Zero, "O auxiliar de áudio do Pragas Telas foi removido.", "Pragas Telas: auxiliar de áudio", MB_ICONINFORMATION);
        return 0;
    }

    static int AtualizarAgora(string[] args)
    {
        Diario.Abrir();
        var de = Valor(args, "--atualizar-de");
        Uri? endereco = de is null ? Atualizacao.Padrao : Uri.TryCreate(de, UriKind.Absolute, out var u) ? u : null;
        if (endereco is null)
        {
            Console.WriteLine($"Endereço inválido: {de}");
            return 2;
        }
        var r = Atualizacao.Atualizar(endereco, Atualizacao.Atual, Diario.Escrever, CancellationToken.None).GetAwaiter().GetResult();
        if (r == Atualizacao.Resultado.JaAtualizado) Diario.Escrever($"Atualização: já está na última versão ({Atualizacao.Atual.ToString(3)}).");
        return r == Atualizacao.Resultado.Falhou ? 1 : 0;
    }

    static int Servir(string[] args)
    {
        var porta = Servidor.PORTA_PADRAO;
        string? token = null;
        Uri? atualizarDe = null;
        bool dev = false, tom = false, sairSozinho = false;
        var extras = new List<string>();
        for (var i = args.FirstOrDefault() == "servir" ? 1 : 0; i < args.Length; i++)
        {
            var valor = i + 1 < args.Length ? args[i + 1] : "";
            if (args[i].StartsWith(Instalacao.ESQUEMA + ":", StringComparison.OrdinalIgnoreCase))
            {
                // A URL é sempre o ÚLTIMO argumento ("exe" [--dev] "%1"): nada pode vir depois dela.
                token = i == args.Length - 1 ? CodigoDaUrl(args[i]) : null;
                if (token is null)
                {
                    Diario.Abrir();
                    Diario.Escrever($"Endereço pragas:// recusado: {args[i]}");
                    return 2;
                }
                sairSozinho = true;
                continue;
            }
            switch (args[i])
            {
                case "--dev": dev = true; break;
                case "--tom": tom = true; break;
                case "--sair-sozinho": sairSozinho = true; break;
                case "--porta" when int.TryParse(valor, out var p) && p is > 1024 and < 65536: porta = p; i++; break;
                case "--token" when Codigo.Valido(valor): token = valor; i++; break;
                case "--origem" when Handshake.OrigemValida(valor): extras.Add(valor); i++; break;
                case "--atualizar-de" when Uri.TryCreate(valor, UriKind.Absolute, out var u) && Atualizacao.EnderecoPermitido(u): atualizarDe = u; i++; break;
                default:
                    Console.WriteLine($"Opção inválida: {args[i]}\n\n{USO}");
                    return 2;
            }
        }
        var origens = new HashSet<string>(Handshake.ORIGENS_PRODUCAO, StringComparer.Ordinal);
        if (dev) origens.UnionWith(Handshake.ORIGENS_DEV);
        origens.UnionWith(extras);

        Diario.Abrir();
        using var fim = new CancellationTokenSource();
        Console.CancelKeyPress += (_, e) =>
        {
            e.Cancel = true;
            fim.Cancel();
        };
        Diario.Escrever($"Windows {Versao()}. Manda o som do PC, MENOS o Discord, para a sua transmissão.{(sairSozinho ? "" : " Ctrl+C fecha.")}");
        if (Instalacao.RodandoDaPastaInstalada) Instalacao.ApagarAntigo(); // sobra de uma atualização
        // Atualização em segundo plano: só no auxiliar instalado aberto pelo site (ou com --atualizar-de).
        // No --dev, só com --atualizar-de: o build local não é trocado pelo publicado.
        var conferir = atualizarDe ?? (sairSozinho && !dev && Instalacao.RodandoDaPastaInstalada ? Atualizacao.Padrao : null);
        if (conferir is not null) _ = Task.Run(() => Atualizacao.Atualizar(conferir, Atualizacao.Atual, Diario.Escrever, fim.Token));
        try
        {
            var r = new Servidor(new Config(porta, token, origens, tom, sairSozinho), Diario.Escrever).Rodar(fim.Token).GetAwaiter().GetResult();
            Diario.Escrever(r == FimDoServidor.CodigoEntregue ? "Este auxiliar fechou (o outro continua)." : "Auxiliar fechado.");
        }
        catch (PortaIndisponivel e)
        {
            Diario.Escrever($"Não deu para abrir a porta {e.Porta}: {e.Message}.");
            return 1;
        }
        return 0;
    }

    static bool Tem(string[] args, string opcao) => args.Contains(opcao);

    static string? Valor(string[] args, string opcao)
    {
        var i = Array.IndexOf(args, opcao);
        return i >= 0 && i + 1 < args.Length ? args[i + 1] : null;
    }

    /// <summary>--esquema só nos testes (para não mexer no pragas:// de verdade).</summary>
    static string Esquema(string[] args)
    {
        var e = Valor(args, "--esquema") ?? Instalacao.ESQUEMA;
        return e.All(c => char.IsAsciiLetterLower(c) || c == '-') ? e : Instalacao.ESQUEMA;
    }

    static int Registrar(string[] args)
    {
        Instalacao.Registrar(Instalacao.ExeAtual, Tem(args, "--dev"), Esquema(args));
        Console.WriteLine($"Registrado: {Esquema(args)}:// abre {Instalacao.ComandoRegistrado(Esquema(args))}");
        return 0;
    }

    static int Desregistrar(string[] args)
    {
        Instalacao.Desregistrar(Esquema(args));
        Console.WriteLine($"Registro de {Esquema(args)}:// removido.");
        return 0;
    }

    static int TestarMixador()
    {
        var falhas = Mixador.Autoteste();
        foreach (var f in falhas) Console.WriteLine($"FALHOU: {f}");
        Console.WriteLine(falhas.Count == 0 ? "mixador: tudo certo" : $"mixador: {falhas.Count} falha(s)");
        return falhas.Count == 0 ? 0 : 1;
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
