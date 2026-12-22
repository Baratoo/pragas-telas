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

    /// <summary>O exe antigo, renomeado durante uma troca (um exe em uso pode ser renomeado, mas não sobrescrito).</summary>
    public static string ExeAntigo => Path.Combine(Pasta, "pragas-auxiliar.old.exe");

    /// <summary>
    /// Copia este auxiliar para a pasta de instalação e registra o pragas:// apontando para a cópia.
    /// Publicado (arquivo único), só o .exe; num build de desenvolvimento, a pasta inteira (exe + dll).
    /// </summary>
    public static void Instalar(bool dev, string esquema = ESQUEMA)
    {
        Directory.CreateDirectory(Pasta);
        if (!RodandoDaPastaInstalada)
        {
            ApagarAntigo();
            // Se houver um auxiliar instalado rodando agora, o exe dele está em uso: renomeia e segue.
            if (File.Exists(ExeInstalado)) File.Move(ExeInstalado, ExeAntigo, overwrite: true);
            var origem = Path.GetDirectoryName(ExeAtual)!;
            var arquivoUnico = !File.Exists(Path.Combine(origem, "pragas-auxiliar.dll"));
            if (arquivoUnico) File.Copy(ExeAtual, ExeInstalado, overwrite: true);
            else
                foreach (var f in Directory.GetFiles(origem))
                    File.Copy(f, Path.Combine(Pasta, Path.GetFileName(f)), overwrite: true);
        }
        Registrar(ExeInstalado, dev, esquema);
    }

    /// <summary>Tira o registro e apaga a pasta (o próprio exe, se estiver rodando dela, sai logo depois).</summary>
    public static void Desinstalar(string esquema = ESQUEMA)
    {
        Desregistrar(esquema);
        if (!Directory.Exists(Pasta)) return;
        var restou = false;
        foreach (var f in Directory.GetFiles(Pasta))
        {
            try
            {
                File.Delete(f);
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException)
            {
                restou = true; // o exe em uso (este, ou um auxiliar aberto agora)
            }
        }
        if (!restou)
        {
            Directory.Delete(Pasta, recursive: true);
            return;
        }
        // Um exe em uso não pode ser apagado por ele mesmo: o cmd apaga a pasta 2 s depois que este sair.
        System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo
        {
            FileName = Path.Combine(Environment.SystemDirectory, "cmd.exe"),
            Arguments = $"/c timeout /t 2 /nobreak >nul & rmdir /s /q \"{Pasta}\"",
            CreateNoWindow = true,
            UseShellExecute = false,
        });
    }

    /// <summary>Apaga o exe antigo de uma troca anterior (se ainda estiver em uso, fica para a próxima).</summary>
    public static void ApagarAntigo()
    {
        try
        {
            if (File.Exists(ExeAntigo)) File.Delete(ExeAntigo);
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            // em uso: um auxiliar antigo ainda está aberto
        }
    }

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
