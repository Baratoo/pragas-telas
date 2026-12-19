# Gera versões pequenas da logo a partir de public/pragas-logo.png (o original NÃO é alterado).
# Saída: public/favicon-32.png, public/favicon-192.png, public/logo-256.png e public/favicon.ico (16, 32, 48).
# O selo é recortado com máscara elíptica e fundo transparente (o original tem fundo branco).
# Uso (PowerShell): powershell -NoProfile -ExecutionPolicy Bypass -File scripts/gerar-favicons.ps1
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$raiz = Split-Path -Parent $PSScriptRoot
$origem = Join-Path $raiz 'public/pragas-logo.png'
$saida = Join-Path $raiz 'public'

# Margem interna da máscara (fração do tamanho), para cortar o branco de fora do anel do selo.
$INSET = 0.006

function New-Icone([System.Drawing.Image]$img, [int]$lado) {
	$bmp = New-Object System.Drawing.Bitmap $lado, $lado, ([System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
	$g = [System.Drawing.Graphics]::FromImage($bmp)
	$g.Clear([System.Drawing.Color]::Transparent)
	$g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
	$g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
	$g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
	$g.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality

	# Escala para caber a altura (maior lado) no quadrado, centralizando na largura.
	$escala = $lado / [Math]::Max($img.Width, $img.Height)
	$w = $img.Width * $escala
	$h = $img.Height * $escala
	$x = ($lado - $w) / 2
	$y = ($lado - $h) / 2

	# Redimensiona primeiro numa imagem intermediária (qualidade melhor que TextureBrush direto do original enorme).
	$tmp = New-Object System.Drawing.Bitmap ([int][Math]::Ceiling($w)), ([int][Math]::Ceiling($h)), ([System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
	$gt = [System.Drawing.Graphics]::FromImage($tmp)
	$gt.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
	$gt.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
	$gt.DrawImage($img, 0, 0, $tmp.Width, $tmp.Height)
	$gt.Dispose()

	$pincel = New-Object System.Drawing.TextureBrush $tmp
	$pincel.TranslateTransform([float]$x, [float]$y)
	$mx = $w * $INSET
	$my = $h * $INSET
	$g.FillEllipse($pincel, [float]($x + $mx), [float]($y + $my), [float]($w - 2 * $mx), [float]($h - 2 * $my))
	$pincel.Dispose()
	$tmp.Dispose()
	$g.Dispose()
	return $bmp
}

function Get-PngBytes([System.Drawing.Bitmap]$bmp) {
	$ms = New-Object System.IO.MemoryStream
	$bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
	$bytes = $ms.ToArray()
	$ms.Dispose()
	return , $bytes
}

$img = [System.Drawing.Image]::FromFile($origem)
try {
	foreach ($par in @(@(32, 'favicon-32.png'), @(192, 'favicon-192.png'), @(256, 'logo-256.png'))) {
		$bmp = New-Icone $img $par[0]
		$bmp.Save((Join-Path $saida $par[1]), [System.Drawing.Imaging.ImageFormat]::Png)
		$bmp.Dispose()
		Write-Output "gerado: public/$($par[1])"
	}

	# .ico com PNGs embutidos (formato aceito por todos os navegadores atuais).
	$tamanhos = @(16, 32, 48)
	$pngs = foreach ($t in $tamanhos) { $b = New-Icone $img $t; , (Get-PngBytes $b); $b.Dispose() }
	$fs = [System.IO.File]::Create((Join-Path $saida 'favicon.ico'))
	$bw = New-Object System.IO.BinaryWriter $fs
	$bw.Write([UInt16]0); $bw.Write([UInt16]1); $bw.Write([UInt16]$tamanhos.Count)
	$offset = 6 + 16 * $tamanhos.Count
	for ($i = 0; $i -lt $tamanhos.Count; $i++) {
		$t = $tamanhos[$i]
		$bw.Write([byte]$t); $bw.Write([byte]$t); $bw.Write([byte]0); $bw.Write([byte]0)
		$bw.Write([UInt16]1); $bw.Write([UInt16]32)
		$bw.Write([UInt32]$pngs[$i].Length); $bw.Write([UInt32]$offset)
		$offset += $pngs[$i].Length
	}
	foreach ($p in $pngs) { $bw.Write([byte[]]$p) }
	$bw.Dispose()
	Write-Output 'gerado: public/favicon.ico (16, 32, 48)'
}
finally {
	$img.Dispose()
}
