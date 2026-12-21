// Handshake WebSocket (RFC 6455, seção 4.2) feito à mão, para conferir Host e Origin ANTES de aceitar.
// Função pura: recebe o texto do pedido HTTP e diz se aceita. Nenhum outro site pode ouvir o áudio do PC:
// o navegador sempre manda o Origin verdadeiro da página, e uma página não consegue forjá-lo.
using System.Security.Cryptography;
using System.Text;

namespace PragasAuxiliar;

sealed record Veredito(bool Aceito, string Motivo, string? Aceite = null);

static class Handshake
{
    public const string CAMINHO = "/audio";
    const string GUID_WS = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

    public static readonly string[] ORIGENS_PRODUCAO = ["https://pragas-telas.pragas-telas.workers.dev"];
    public static readonly string[] ORIGENS_DEV = ["http://localhost:8787", "http://127.0.0.1:8787"];

    /// <summary>Confere um pedido de upgrade. Só aceita GET /audio, Host local na nossa porta e Origin da lista.</summary>
    public static Veredito Avaliar(string pedido, IReadOnlySet<string> origens, int porta)
    {
        var linhas = pedido.Split("\r\n");
        var inicio = linhas[0].Split(' ');
        if (inicio.Length != 3 || inicio[0] != "GET" || !inicio[2].StartsWith("HTTP/1.1", StringComparison.Ordinal))
            return new(false, "pedido não é GET HTTP/1.1");
        if (inicio[1] != CAMINHO) return new(false, $"caminho {inicio[1]}");

        var cabecalhos = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (var linha in linhas.Skip(1))
        {
            if (linha.Length == 0) break;
            var dois = linha.IndexOf(':');
            if (dois <= 0) return new(false, "cabeçalho malformado");
            var nome = linha[..dois].Trim();
            // Cabeçalho repetido (dois Origin, por exemplo) é recusado: não há como saber qual vale.
            if (!cabecalhos.TryAdd(nome, linha[(dois + 1)..].Trim())) return new(false, $"cabeçalho repetido: {nome}");
        }

        // Host local: barra o "DNS rebinding" (um domínio que passa a apontar para 127.0.0.1).
        var host = cabecalhos.GetValueOrDefault("Host");
        if (host != $"127.0.0.1:{porta}" && host != $"localhost:{porta}") return new(false, $"Host {host ?? "ausente"}");

        var origem = cabecalhos.GetValueOrDefault("Origin");
        if (origem is null) return new(false, "sem Origin (não veio de um navegador)");
        if (!origens.Contains(origem)) return new(false, $"Origin não autorizado: {origem}");

        if (!Contem(cabecalhos.GetValueOrDefault("Upgrade"), "websocket")) return new(false, "sem Upgrade: websocket");
        if (!Contem(cabecalhos.GetValueOrDefault("Connection"), "upgrade")) return new(false, "sem Connection: Upgrade");
        if (cabecalhos.GetValueOrDefault("Sec-WebSocket-Version") != "13") return new(false, "versão do WebSocket diferente de 13");

        var chave = cabecalhos.GetValueOrDefault("Sec-WebSocket-Key") ?? "";
        var bytes = new byte[24];
        if (!Convert.TryFromBase64String(chave, bytes, out var n) || n != 16) return new(false, "Sec-WebSocket-Key inválida");
        var aceite = Convert.ToBase64String(SHA1.HashData(Encoding.ASCII.GetBytes(chave + GUID_WS)));
        return new(true, "ok", aceite);
    }

    /// <summary>Lista de tokens separados por vírgula contém o valor (sem diferenciar maiúsculas).</summary>
    static bool Contem(string? lista, string valor) =>
        lista is not null && lista.Split(',').Any(t => t.Trim().Equals(valor, StringComparison.OrdinalIgnoreCase));

    /// <summary>Origem válida para --origem: esquema http(s), host e porta opcional; sem caminho.</summary>
    public static bool OrigemValida(string origem) =>
        Uri.TryCreate(origem, UriKind.Absolute, out var u)
        && (u.Scheme == "https" || u.Scheme == "http")
        && origem == u.GetLeftPart(UriPartial.Authority);
}

/// <summary>Código curto da sessão: 6 caracteres sem os ambíguos (0/O, 1/I/L).</summary>
static class Codigo
{
    const string ALFABETO = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

    public static string Novo() => RandomNumberGenerator.GetString(ALFABETO, 6);

    /// <summary>Formato aceito em --token: 6 a 32 caracteres do alfabeto.</summary>
    public static bool Valido(string s) => s.Length is >= 6 and <= 32 && s.All(ALFABETO.Contains);

    /// <summary>Comparação em tempo constante (não revela quantos caracteres acertou).</summary>
    public static bool Confere(string recebido, string esperado) =>
        CryptographicOperations.FixedTimeEquals(Encoding.UTF8.GetBytes(recebido), Encoding.UTF8.GetBytes(esperado));

    public static string Exibir(string codigo) => codigo.Length == 6 ? $"{codigo[..3]} {codigo[3..]}" : codigo;
}
