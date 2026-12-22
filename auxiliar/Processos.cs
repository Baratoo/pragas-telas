// Árvore de processos e sessões de áudio (quem está tocando som).
using System.Runtime.InteropServices;

namespace PragasAuxiliar;

record Processo(uint Pid, uint PidPai, string Nome);

record SessaoAudio(uint Pid, string Nome, bool Ativa, float Pico);

static class Processos
{
    public static Dictionary<uint, Processo> Listar()
    {
        var foto = Nativo.CreateToolhelp32Snapshot(2 /* TH32CS_SNAPPROCESS */, 0);
        if (foto == new IntPtr(-1)) throw new FalhaApi("Listar processos", Marshal.GetHRForLastWin32Error());
        try
        {
            var lista = new Dictionary<uint, Processo>();
            var p = new Nativo.ProcessEntry32 { Tamanho = (uint)Marshal.SizeOf<Nativo.ProcessEntry32>(), Nome = "" };
            for (var ok = Nativo.Process32First(foto, ref p); ok; ok = Nativo.Process32Next(foto, ref p))
                lista[p.Pid] = new Processo(p.Pid, p.PidPai, p.Nome);
            return lista;
        }
        finally
        {
            Nativo.CloseHandle(foto);
        }
    }

    /// <summary>Processos com este nome cujo pai não tem o mesmo nome.</summary>
    public static List<Processo> Raizes(Dictionary<uint, Processo> todos, string nome)
    {
        bool Mesmo(Processo p) => p.Nome.Equals(nome, StringComparison.OrdinalIgnoreCase);
        return todos.Values.Where(p => Mesmo(p) && !(todos.TryGetValue(p.PidPai, out var pai) && Mesmo(pai))).ToList();
    }

    public static readonly string[] NOMES_DISCORD = ["Discord.exe", "DiscordPTB.exe", "DiscordCanary.exe"];

    /// <summary>
    /// O Discord a excluir: a raiz da árvore de processos. Com mais de um aberto (ex.: Discord e PTB),
    /// prefere o que tem sessão de áudio na árvore, porque o loopback exclui uma árvore só.
    /// </summary>
    public static (Processo? escolhido, int abertos) Discord(Dictionary<uint, Processo> todos)
    {
        var raizes = NOMES_DISCORD.SelectMany(n => Raizes(todos, n)).OrderBy(p => p.Pid).ToList();
        if (raizes.Count <= 1) return (raizes.FirstOrDefault(), raizes.Count);
        var comSom = Sessoes.Listar(todos).Select(s => s.Pid).ToHashSet();
        return (raizes.FirstOrDefault(r => Arvore(todos, r.Pid).Overlaps(comSom)) ?? raizes[0], raizes.Count);
    }

    /// <summary>Todas as raízes de Discord abertas (normal, PTB, Canary).</summary>
    public static List<Processo> Discords(Dictionary<uint, Processo> todos) =>
        NOMES_DISCORD.SelectMany(n => Raizes(todos, n)).OrderBy(p => p.Pid).ToList();

    /// <summary>
    /// Sobe pelos pais de MESMO nome até a raiz (ex.: processo de rede do Edge → msedge.exe principal).
    /// Para no primeiro pai com outro nome, que pode ser um PID reaproveitado.
    /// </summary>
    public static Processo? RaizDe(Dictionary<uint, Processo> todos, uint pid)
    {
        if (!todos.TryGetValue(pid, out var atual)) return null;
        for (var passos = 0; passos < 64; passos++)
        {
            if (atual.PidPai == atual.Pid || !todos.TryGetValue(atual.PidPai, out var pai)) break;
            if (!pai.Nome.Equals(atual.Nome, StringComparison.OrdinalIgnoreCase)) break;
            atual = pai;
        }
        return atual;
    }

    /// <summary>A raiz e todos os descendentes.</summary>
    public static HashSet<uint> Arvore(Dictionary<uint, Processo> todos, uint raiz)
    {
        var arvore = new HashSet<uint> { raiz };
        for (var cresceu = true; cresceu;)
        {
            cresceu = false;
            foreach (var p in todos.Values)
                if (p.Pid != 0 && arvore.Contains(p.PidPai) && arvore.Add(p.Pid)) cresceu = true;
        }
        return arvore;
    }
}

static class Sessoes
{
    /// <summary>Sessões de todos os dispositivos de saída ligados (o Discord pode usar um que não é o padrão).</summary>
    public static List<SessaoAudio> Listar(Dictionary<uint, Processo> processos)
    {
        var lista = new List<SessaoAudio>();
        var enumerador = (IMMDeviceEnumerator)new MMDeviceEnumerator();
        FalhaApi.Conferir(enumerador.EnumAudioEndpoints(0 /* eRender */, 1 /* DEVICE_STATE_ACTIVE */, out var dispositivos), "EnumAudioEndpoints");
        dispositivos.GetCount(out var total);
        for (uint i = 0; i < total; i++)
        {
            if (dispositivos.Item(i, out var dispositivo) < 0) continue;
            var iid = typeof(IAudioSessionManager2).GUID;
            if (dispositivo.Activate(ref iid, 23 /* CLSCTX_ALL */, IntPtr.Zero, out var g) < 0 || g is not IAudioSessionManager2 gerente) continue;
            if (gerente.GetSessionEnumerator(out var sessoes) < 0) continue;
            sessoes.GetCount(out var n);
            for (var k = 0; k < n; k++)
            {
                if (sessoes.GetSession(k, out var s) < 0 || s is not IAudioSessionControl2 c) continue;
                c.GetState(out var estado);
                c.GetProcessId(out var pid);
                if (estado == 2 || pid == 0 || c.IsSystemSoundsSession() == 0) continue;
                float pico = 0;
                if (s is IAudioMeterInformation medidor) medidor.GetPeakValue(out pico);
                lista.Add(new SessaoAudio(pid, processos.TryGetValue(pid, out var p) ? p.Nome : "?", estado == 1, pico));
            }
        }
        return lista
            .GroupBy(s => s.Pid)
            .Select(g => new SessaoAudio(g.Key, g.First().Nome, g.Any(s => s.Ativa), g.Max(s => s.Pico)))
            .OrderByDescending(s => s.Ativa).ThenBy(s => s.Nome)
            .ToList();
    }
}
