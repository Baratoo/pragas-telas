// Quem está do outro lado da conexão local? (para excluir da captura o navegador que abriu o site)
//
// A tabela TCP do Windows (GetExtendedTcpTable, sem administrador) diz o PID dono de cada ponta.
// A conexão do site é 127.0.0.1:<porta do cliente> -> 127.0.0.1:47913; a linha com essa porta local
// pertence ao processo que conectou. No Chrome/Edge é o processo de rede (filho do processo principal);
// subimos pelos pais de MESMO nome até a raiz do navegador, cuja árvore inclui o serviço de áudio.
//
// Por que é seguro:
// - O PID vem do Windows, nunca do que o site manda; e só é consultado para uma conexão já autorizada
//   (Origin + código). A conexão está viva durante a consulta, então o PID não foi reaproveitado.
// - Ao subir pelos pais, só aceitamos pai com o MESMO nome de executável: um PID de pai reaproveitado
//   por outro programa interrompe a subida.
// - O pior caso é excluir o processo errado: sai menos som. Nada é lido nem escrito no outro processo.
using System.Net;
using System.Runtime.InteropServices;

namespace PragasAuxiliar;

static class Rede
{
    const int AF_INET = 2;
    const int TCP_TABLE_OWNER_PID_ALL = 5;
    const uint LOOPBACK = 0x0100007F; // 127.0.0.1 em ordem de rede, lido como uint little-endian

    [StructLayout(LayoutKind.Sequential)]
    struct LinhaTcp
    {
        public uint Estado, EnderecoLocal, PortaLocal, EnderecoRemoto, PortaRemota, Pid;
    }

    [DllImport("iphlpapi.dll", SetLastError = true)]
    static extern uint GetExtendedTcpTable(IntPtr tabela, ref int tamanho, bool ordenar, int familia, int classe, uint reservado);

    static int Porta(uint valor) => (int)(((valor & 0xFF) << 8) | ((valor >> 8) & 0xFF));

    /// <summary>PID do processo que abriu a conexão vinda de `cliente` para a nossa `portaServidor`; null se não achar.</summary>
    public static uint? PidDoCliente(IPEndPoint cliente, int portaServidor)
    {
        if (!IPAddress.IsLoopback(cliente.Address)) return null;
        var tamanho = 0;
        GetExtendedTcpTable(IntPtr.Zero, ref tamanho, false, AF_INET, TCP_TABLE_OWNER_PID_ALL, 0);
        for (var tentativa = 0; tentativa < 3; tentativa++)
        {
            var mem = Marshal.AllocHGlobal(tamanho);
            try
            {
                var r = GetExtendedTcpTable(mem, ref tamanho, false, AF_INET, TCP_TABLE_OWNER_PID_ALL, 0);
                if (r == 122 /* ERROR_INSUFFICIENT_BUFFER */) continue;
                if (r != 0) return null;
                var n = Marshal.ReadInt32(mem);
                var passo = Marshal.SizeOf<LinhaTcp>();
                for (var i = 0; i < n; i++)
                {
                    var l = Marshal.PtrToStructure<LinhaTcp>(mem + 4 + i * passo);
                    if (l.EnderecoLocal == LOOPBACK && Porta(l.PortaLocal) == cliente.Port && Porta(l.PortaRemota) == portaServidor)
                        return l.Pid;
                }
                return null;
            }
            finally
            {
                Marshal.FreeHGlobal(mem);
            }
        }
        return null;
    }
}
