// Atualização automática: o site publica /auxiliar/versao.json junto com o exe (scripts/publicar-auxiliar.mjs).
//
//   {"versao":"1.0.1","arquivo":"pragas-auxiliar.exe","sha256":"<64 hex>","tamanho":10987654}
//
// Ao abrir pelo site, o auxiliar instalado confere em segundo plano. Versão MAIOR: baixa ao lado, confere
// tamanho e SHA-256, renomeia o exe em uso para .old.exe (o Windows deixa renomear um exe aberto) e põe o novo
// no lugar. A sessão atual segue com a versão velha; a próxima abertura já usa a nova, e apaga o .old.exe.
//
// Segurança: só baixa do próprio site (HTTPS; http só para 127.0.0.1/localhost, em testes e no dev), e só do
// mesmo endereço do versao.json. O SHA-256 protege contra download corrompido ou cortado; quem controla o site
// já controla o que as pessoas baixam no botão "Baixar o auxiliar", então a confiança é a mesma.
using System.Net.Http;
using System.Security.Cryptography;
using System.Text.Json;

namespace PragasAuxiliar;

sealed record VersaoPublicada(Version Versao, string Arquivo, string Sha256, long Tamanho);

static class Atualizacao
{
    const long TAMANHO_MAXIMO = 64L * 1024 * 1024;

    /// <summary>Endereço do versao.json no site publicado.</summary>
    public static Uri Padrao => new(Handshake.ORIGENS_PRODUCAO[0] + "/auxiliar/versao.json");

    public static Version Atual =>
        typeof(Atualizacao).Assembly.GetName().Version is { } v ? new Version(v.Major, v.Minor, Math.Max(v.Build, 0)) : new Version(0, 0, 0);

    /// <summary>HTTPS, ou http só no próprio PC (testes e dev).</summary>
    public static bool EnderecoPermitido(Uri u) =>
        u.Scheme == Uri.UriSchemeHttps || (u.Scheme == Uri.UriSchemeHttp && (u.IsLoopback || u.Host == "localhost"));

    /// <summary>Lê o versao.json; null se faltar campo ou algum valor for estranho.</summary>
    public static VersaoPublicada? Ler(string json)
    {
        try
        {
            using var doc = JsonDocument.Parse(json);
            var r = doc.RootElement;
            if (r.ValueKind != JsonValueKind.Object) return null;
            var versao = r.TryGetProperty("versao", out var v) && v.ValueKind == JsonValueKind.String && Version.TryParse(v.GetString(), out var ver) ? ver : null;
            var arquivo = r.TryGetProperty("arquivo", out var a) && a.ValueKind == JsonValueKind.String ? a.GetString() : null;
            var sha = r.TryGetProperty("sha256", out var s) && s.ValueKind == JsonValueKind.String ? s.GetString()?.ToLowerInvariant() : null;
            var tamanho = r.TryGetProperty("tamanho", out var t) && t.TryGetInt64(out var tam) ? tam : 0;
            // Só um nome de arquivo simples, na mesma pasta do versao.json (nada de "../" nem outro site).
            if (versao is null || arquivo is null || sha is null) return null;
            if (arquivo.Length is 0 or > 64 || !arquivo.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) || !arquivo.All(c => char.IsAsciiLetterOrDigit(c) || c is '-' or '_' or '.') || arquivo.Contains("..")) return null;
            if (sha.Length != 64 || !sha.All(Uri.IsHexDigit)) return null;
            if (tamanho is <= 0 or > TAMANHO_MAXIMO) return null;
            return new VersaoPublicada(versao, arquivo, sha, tamanho);
        }
        catch (JsonException)
        {
            return null;
        }
    }

    public enum Resultado { JaAtualizado, Atualizado, Falhou }

    /// <summary>Confere e, se houver versão maior, troca o exe instalado (em Instalacao.Pasta).</summary>
    public static async Task<Resultado> Atualizar(Uri endereco, Version atual, Action<string> log, CancellationToken ct)
    {
        if (!EnderecoPermitido(endereco))
        {
            log($"Atualização: endereço recusado ({endereco}).");
            return Resultado.Falhou;
        }
        var temporario = Path.Combine(Instalacao.Pasta, "pragas-auxiliar.novo.exe");
        try
        {
            using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(60) };
            http.DefaultRequestHeaders.UserAgent.ParseAdd($"pragas-auxiliar/{atual}");
            var publicada = Ler(await http.GetStringAsync(endereco, ct));
            if (publicada is null)
            {
                log("Atualização: versao.json inválido.");
                return Resultado.Falhou;
            }
            if (publicada.Versao <= atual) return Resultado.JaAtualizado;

            log($"Atualização: baixando a versão {publicada.Versao} (esta é a {atual}).");
            var arquivo = new Uri(endereco, publicada.Arquivo);
            using (var resposta = await http.GetAsync(arquivo, HttpCompletionOption.ResponseHeadersRead, ct))
            {
                resposta.EnsureSuccessStatusCode();
                await using var entrada = await resposta.Content.ReadAsStreamAsync(ct);
                await using var saida = File.Create(temporario);
                var buffer = new byte[81920];
                long total = 0;
                int lidos;
                while ((lidos = await entrada.ReadAsync(buffer, ct)) > 0)
                {
                    total += lidos;
                    if (total > publicada.Tamanho) throw new InvalidDataException("arquivo maior que o anunciado");
                    await saida.WriteAsync(buffer.AsMemory(0, lidos), ct);
                }
            }
            var info = new FileInfo(temporario);
            if (info.Length != publicada.Tamanho) throw new InvalidDataException($"tamanho {info.Length}, esperado {publicada.Tamanho}");
            string sha;
            await using (var f = File.OpenRead(temporario)) sha = Convert.ToHexString(await SHA256.HashDataAsync(f, ct)).ToLowerInvariant();
            if (sha != publicada.Sha256) throw new InvalidDataException("SHA-256 não confere");

            Instalacao.ApagarAntigo();
            var renomeou = false;
            if (File.Exists(Instalacao.ExeInstalado))
            {
                File.Move(Instalacao.ExeInstalado, Instalacao.ExeAntigo, overwrite: true);
                renomeou = true;
            }
            try
            {
                File.Move(temporario, Instalacao.ExeInstalado);
            }
            catch when (renomeou)
            {
                File.Move(Instalacao.ExeAntigo, Instalacao.ExeInstalado); // devolve o antigo: nunca fica sem exe
                throw;
            }
            log($"Atualização: versão {publicada.Versao} instalada. Vale a partir da próxima vez que o site abrir o auxiliar.");
            return Resultado.Atualizado;
        }
        catch (Exception e) when (e is HttpRequestException or IOException or InvalidDataException or UnauthorizedAccessException or TaskCanceledException)
        {
            log($"Atualização: falhou ({e.Message}). Fica a versão {atual}.");
            try
            {
                File.Delete(temporario);
            }
            catch (Exception e2) when (e2 is IOException or UnauthorizedAccessException)
            {
                // fica para a próxima
            }
            return Resultado.Falhou;
        }
    }
}
