param(
  [Parameter(Mandatory = $true)]
  [string]$InputPath,
  [Parameter(Mandatory = $true)]
  [string]$OutputPdfPath
)

$ErrorActionPreference = 'Stop'
$fullIn = [System.IO.Path]::GetFullPath($InputPath)
$fullOut = [System.IO.Path]::GetFullPath($OutputPdfPath)

# Method 1: Pixel-perfect conversion via installed Microsoft Word COM (if available)
try {
  $word = New-Object -ComObject Word.Application
  $word.Visible = $false
  $word.DisplayAlerts = 0
  try {
    $doc = $word.Documents.Open($fullIn, $false, $true)
    # 17 = wdExportFormatPDF
    $doc.ExportAsFixedFormat($fullOut, 17)
    $doc.Close($false)
    Write-Output '{"mode":"pdf"}'
    exit 0
  } finally {
    $word.Quit()
    [System.Runtime.InteropServices.Marshal]::ReleaseComObject($word) | Out-Null
  }
} catch {
  # Fall back to built-in .docx XML extraction if Word is not installed
}

# Method 2: Pure offline .docx ZIP/XML paragraph extraction (works without Microsoft Word)
try {
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  $zip = [System.IO.Compression.ZipFile]::OpenRead($fullIn)
  try {
    $entry = $zip.GetEntry('word/document.xml')
    if ($null -eq $entry) {
      throw 'Not a valid .docx archive (missing word/document.xml).'
    }
    $sr = New-Object System.IO.StreamReader($entry.Open(), [System.Text.Encoding]::UTF8)
    $xmlStr = $sr.ReadToEnd()
    $sr.Close()
  } finally {
    $zip.Dispose()
  }

  [xml]$xmlDoc = $xmlStr
  $ns = New-Object System.Xml.XmlNamespaceManager($xmlDoc.NameTable)
  $ns.AddNamespace('w', 'http://schemas.openxmlformats.org/wordprocessingml/2006/main')
  $paras = $xmlDoc.SelectNodes('//w:p', $ns)
  $lines = @()
  foreach ($p in $paras) {
    $runs = $p.SelectNodes('.//w:t', $ns)
    $lineText = ($runs | ForEach-Object { $_.InnerText }) -join ''
    $lines += $lineText
  }
  $textOut = $lines -join "`n"
  $payload = [PSCustomObject]@{ mode = 'text'; text = $textOut } | ConvertTo-Json -Compress
  Write-Output $payload
  exit 0
} catch {
  throw "Could not convert Word file: $($_.Exception.Message)"
}
