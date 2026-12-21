// Declarações COM do WASAPI usadas pelo protótipo. A ORDEM dos métodos é a da vtable: não mudar.
using System.Runtime.InteropServices;

namespace PrototipoAudio;

/// <summary>Falha de uma chamada do Windows, com a etapa e o HRESULT.</summary>
sealed class FalhaApi(string etapa, int hr) : Exception($"{etapa}: HRESULT 0x{hr:X8}")
{
    public string Etapa { get; } = etapa;
    public int Hr { get; } = hr;

    public static void Conferir(int hr, string etapa)
    {
        if (hr < 0) throw new FalhaApi(etapa, hr);
    }
}

[StructLayout(LayoutKind.Sequential, Pack = 1)]
struct WaveFormatEx
{
    public ushort Tag, Canais;
    public uint AmostrasPorSegundo, BytesPorSegundo;
    public ushort AlinhamentoBloco, BitsPorAmostra, TamanhoExtra;
}

/// <summary>AUDIOCLIENT_ACTIVATION_PARAMS com AUDIOCLIENT_PROCESS_LOOPBACK_PARAMS.</summary>
[StructLayout(LayoutKind.Sequential)]
struct ParametrosAtivacao
{
    public int TipoAtivacao; // 1 = AUDIOCLIENT_ACTIVATION_TYPE_PROCESS_LOOPBACK
    public uint PidAlvo;
    public int Modo; // 0 = INCLUDE_TARGET_PROCESS_TREE, 1 = EXCLUDE_TARGET_PROCESS_TREE
}

/// <summary>PROPVARIANT do tipo VT_BLOB (layout de 64 bits).</summary>
[StructLayout(LayoutKind.Explicit, Size = 24)]
struct PropVariantBlob
{
    [FieldOffset(0)] public ushort Vt;
    [FieldOffset(8)] public uint Tamanho;
    [FieldOffset(16)] public IntPtr Dados;
}

[ComImport, Guid("94ea2b94-e9cc-49e0-c0ff-ee64ca8f5b90"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAgileObject;

[ComImport, Guid("41D949AB-9862-444A-80F6-C261334DA5EB"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IActivateAudioInterfaceCompletionHandler
{
    void ActivateCompleted(IActivateAudioInterfaceAsyncOperation operacao);
}

[ComImport, Guid("72A22D78-CDE4-431D-B8CC-843A71199B6D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IActivateAudioInterfaceAsyncOperation
{
    [PreserveSig] int GetActivateResult(out int resultado, [MarshalAs(UnmanagedType.IUnknown)] out object? interfaceAtivada);
}

[ComImport, Guid("1CB9AD4C-DBFA-4c32-B178-C2F568A703B2"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioClient
{
    [PreserveSig] int Initialize(int modo, uint flags, long duracaoBuffer, long periodo, ref WaveFormatEx formato, IntPtr sessao);
    [PreserveSig] int GetBufferSize(out uint quadros);
    [PreserveSig] int GetStreamLatency(out long latencia);
    [PreserveSig] int GetCurrentPadding(out uint quadros);
    [PreserveSig] int IsFormatSupported(int modo, ref WaveFormatEx formato, out IntPtr maisProximo);
    [PreserveSig] int GetMixFormat(out IntPtr formato);
    [PreserveSig] int GetDevicePeriod(out long padrao, out long minimo);
    [PreserveSig] int Start();
    [PreserveSig] int Stop();
    [PreserveSig] int Reset();
    [PreserveSig] int SetEventHandle(IntPtr evento);
    [PreserveSig] int GetService(ref Guid iid, [MarshalAs(UnmanagedType.IUnknown)] out object? servico);
}

[ComImport, Guid("C8ADBD64-E71E-48a0-A4DE-185C395CD317"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioCaptureClient
{
    [PreserveSig] int GetBuffer(out IntPtr dados, out uint quadros, out uint flags, out ulong posicao, out ulong qpc);
    [PreserveSig] int ReleaseBuffer(uint quadros);
    [PreserveSig] int GetNextPacketSize(out uint quadros);
}

[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
class MMDeviceEnumerator;

[ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator
{
    [PreserveSig] int EnumAudioEndpoints(int fluxo, uint estados, out IMMDeviceCollection dispositivos);
}

[ComImport, Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceCollection
{
    [PreserveSig] int GetCount(out uint total);
    [PreserveSig] int Item(uint indice, out IMMDevice dispositivo);
}

[ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice
{
    [PreserveSig] int Activate(ref Guid iid, uint contexto, IntPtr parametros, [MarshalAs(UnmanagedType.IUnknown)] out object? ativada);
}

[ComImport, Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioSessionManager2
{
    [PreserveSig] int GetAudioSessionControl(IntPtr guid, uint flags, out IntPtr controle);
    [PreserveSig] int GetSimpleAudioVolume(IntPtr guid, uint flags, out IntPtr volume);
    [PreserveSig] int GetSessionEnumerator(out IAudioSessionEnumerator sessoes);
}

[ComImport, Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioSessionEnumerator
{
    [PreserveSig] int GetCount(out int total);
    [PreserveSig] int GetSession(int indice, [MarshalAs(UnmanagedType.IUnknown)] out object? sessao);
}

/// <summary>IAudioSessionControl2, com os 9 métodos de IAudioSessionControl antes dos seus.</summary>
[ComImport, Guid("BFB7FF88-7239-4FC9-8FA2-07C950BE9C6D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioSessionControl2
{
    [PreserveSig] int GetState(out int estado); // 0 inativa, 1 ativa, 2 expirada
    [PreserveSig] int GetDisplayName(out IntPtr nome);
    [PreserveSig] int SetDisplayName(IntPtr nome, IntPtr contexto);
    [PreserveSig] int GetIconPath(out IntPtr caminho);
    [PreserveSig] int SetIconPath(IntPtr caminho, IntPtr contexto);
    [PreserveSig] int GetGroupingParam(out Guid grupo);
    [PreserveSig] int SetGroupingParam(IntPtr grupo, IntPtr contexto);
    [PreserveSig] int RegisterAudioSessionNotification(IntPtr eventos);
    [PreserveSig] int UnregisterAudioSessionNotification(IntPtr eventos);
    [PreserveSig] int GetSessionIdentifier(out IntPtr id);
    [PreserveSig] int GetSessionInstanceIdentifier(out IntPtr id);
    [PreserveSig] int GetProcessId(out uint pid);
    [PreserveSig] int IsSystemSoundsSession(); // S_OK = sons do sistema
}

[ComImport, Guid("C02216F6-8C67-4B5B-9D00-D008E73E0064"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioMeterInformation
{
    [PreserveSig] int GetPeakValue(out float pico);
}

static class Nativo
{
    /// <summary>VIRTUAL_AUDIO_DEVICE_PROCESS_LOOPBACK</summary>
    public const string DispositivoLoopback = @"VAD\Process_Loopback";

    [DllImport("mmdevapi.dll", ExactSpelling = true)]
    public static extern int ActivateAudioInterfaceAsync(
        [MarshalAs(UnmanagedType.LPWStr)] string dispositivo,
        ref Guid iid,
        IntPtr parametros,
        IActivateAudioInterfaceCompletionHandler aoTerminar,
        out IActivateAudioInterfaceAsyncOperation operacao);

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    public struct OsVersionInfo
    {
        public uint Tamanho, Maior, Menor, Build, Plataforma;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string ServicePack;
    }

    [DllImport("ntdll.dll")]
    static extern int RtlGetVersion(ref OsVersionInfo info);

    public static OsVersionInfo VersaoWindows()
    {
        var v = new OsVersionInfo { Tamanho = (uint)Marshal.SizeOf<OsVersionInfo>(), ServicePack = "" };
        RtlGetVersion(ref v);
        return v;
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    public struct ProcessEntry32
    {
        public uint Tamanho, Uso, Pid;
        public IntPtr Heap;
        public uint Modulo, Threads, PidPai;
        public int Prioridade;
        public uint Flags;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string Nome;
    }

    [DllImport("kernel32.dll", SetLastError = true)]
    public static extern IntPtr CreateToolhelp32Snapshot(uint flags, uint pid);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, EntryPoint = "Process32FirstW")]
    public static extern bool Process32First(IntPtr foto, ref ProcessEntry32 p);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, EntryPoint = "Process32NextW")]
    public static extern bool Process32Next(IntPtr foto, ref ProcessEntry32 p);
    [DllImport("kernel32.dll")]
    public static extern bool CloseHandle(IntPtr h);
}
