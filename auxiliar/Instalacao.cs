// Protocolo pragas:// (HKCU, sem administrador), pasta de instalação e registro em arquivo.
using Microsoft.Win32;

namespace PragasAuxiliar;

static class Instalacao
{
    public const string ESQUEMA = "pragas";
    public const string NOME_EXE = "pragas-auxiliar.exe";

    /// <summary>%LOCALAPPDATA%\Pragas-Telas (ou a pasta passada em --pasta-instalacao, nos testes).</summary>
    public static string Pasta { get; set; } =
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Pragas-Telas");

    public static string ExeInstalado => Path.Combine(Pasta, NOME_EXE);
    public static string ExeAtual => Environment.ProcessPath ?? throw new InvalidOperationException("sem caminho do executável");

    public static bool RodandoDaPastaInstalada =>
        string.Equals(Path.GetFullPath(ExeAtual), Path.GetFullPath(ExeInstalado), StringComparison.OrdinalIgnoreCase);

    /// <summary>
    /// Registra `esquema://` em HKCU\Software\Classes (só para este usuário; não precisa de administrador).
    /// O comando passa a URL como ÚLTIMO argumento, entre aspas: "exe" [--dev] "%1".
    /// </summary>
    public static void Registrar(string exe, bool dev, string esquema = ESQUEMA)
    {
        using var raiz = Registry.CurrentUser.CreateSubKey($@"Software\Classes\{esquema}");
        raiz.SetValue("", "URL:Pragas Telas (auxiliar de áudio)");
        raiz.SetValue("URL Protocol", "");
        using var icone = raiz.CreateSubKey("DefaultIcon");
        icone.SetValue("", $"\"{exe}\",0");
        using var comando = raiz.CreateSubKey(@"shell\open\command");
        comando.SetValue("", $"\"{exe}\"{(dev ? " --dev" : "")} \"%1\"");
    }

    public static void Desregistrar(string esquema = ESQUEMA) =>
        Registry.CurrentUser.DeleteSubKeyTree($@"Software\Classes\{esquema}", throwOnMissingSubKey: false);

    /// <summary>O comando registrado hoje (null se não houver).</summary>
    public static string? ComandoRegistrado(string esquema = ESQUEMA)
    {
        using var k = Registry.CurrentUser.OpenSubKey($@"Software\Classes\{esquema}\shell\open\command");
        return k?.GetValue("") as string;
    }
}

/// <summary>Registro em arquivo (%LOCALAPPDATA%\Pragas-Telas\auxiliar.log), porque aberto pelo site não há janela.</summary>
static class Diario
{
    static readonly object trava = new();
    static string? arquivo;

    public static void Abrir()
    {
        try
        {
            Directory.CreateDirectory(Instalacao.Pasta);
            arquivo = Path.Combine(Instalacao.Pasta, "auxiliar.log");
            if (File.Exists(arquivo) && new FileInfo(arquivo).Length > 1_000_000) File.Move(arquivo, arquivo + ".1", overwrite: true);
        }
        catch (IOException)
        {
            arquivo = null;
        }
        catch (UnauthorizedAccessException)
        {
            arquivo = null;
        }
    }

    public static void Escrever(string texto)
    {
        lock (trava)
        {
            var linha = texto.Length == 0 ? "" : $"[{DateTime.Now:HH:mm:ss}] {texto}";
            try
            {
                Console.WriteLine(linha);
            }
            catch (IOException)
            {
                // sem console
            }
            if (arquivo is null) return;
            try
            {
                File.AppendAllText(arquivo, (texto.Length == 0 ? "" : $"{DateTime.Now:yyyy-MM-dd} {linha}") + Environment.NewLine);
            }
            catch (IOException)
            {
                // outro auxiliar escrevendo ao mesmo tempo: perde a linha
            }
        }
    }
}
