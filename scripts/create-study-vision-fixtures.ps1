param([Parameter(Mandatory=$true)][string]$OutputDirectory)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
[System.IO.Directory]::CreateDirectory($OutputDirectory) | Out-Null
function Draw-StudyFixture([string]$Name, [scriptblock]$Draw, [bool]$Jpeg = $false) {
  $bitmap = [System.Drawing.Bitmap]::new(900, 600)
  $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
  $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $graphics.Clear([System.Drawing.Color]::White)
  $pen = [System.Drawing.Pen]::new([System.Drawing.Color]::Black, 4)
  $font = [System.Drawing.Font]::new('Arial', 26)
  try {
    & $Draw
    $ext = if ($Jpeg) { 'jpg' } else { 'png' }
    $format = if ($Jpeg) { [System.Drawing.Imaging.ImageFormat]::Jpeg } else { [System.Drawing.Imaging.ImageFormat]::Png }
    $bitmap.Save((Join-Path $OutputDirectory "$Name.$ext"), $format)
  } finally { $font.Dispose(); $pen.Dispose(); $graphics.Dispose(); $bitmap.Dispose() }
}
function Write-StudyLabel([string]$Text, [int]$X, [int]$Y) {
  $graphics.DrawString($Text, $font, [System.Drawing.Brushes]::Black, [single]$X, [single]$Y)
}
Draw-StudyFixture 'printed' { Write-StudyLabel 'Cell division: mitosis' 50 50; Write-StudyLabel 'A cell divides into two daughter cells.' 50 120 }
Draw-StudyFixture 'handwritten' {
  $italic = [System.Drawing.Font]::new('Comic Sans MS', 30, [System.Drawing.FontStyle]::Italic)
  try { $graphics.DrawString('Force = mass x acceleration', $italic, [System.Drawing.Brushes]::Black, 50, 80) } finally { $italic.Dispose() }
} $true
Draw-StudyFixture 'geometry' {
  $graphics.DrawLine($pen, 150, 450, 150, 120); $graphics.DrawLine($pen, 150, 450, 650, 450); $graphics.DrawLine($pen, 150, 120, 650, 450)
  Write-StudyLabel 'A' 105 70; Write-StudyLabel 'B' 105 450; Write-StudyLabel 'C' 660 450; Write-StudyLabel '90 degrees' 165 370
}
Draw-StudyFixture 'circuit' {
  $graphics.DrawRectangle($pen, 150, 150, 500, 300); $graphics.FillRectangle([System.Drawing.Brushes]::White, 320, 130, 150, 40)
  $graphics.DrawRectangle($pen, 320, 135, 150, 30); Write-StudyLabel 'R = 10 ohm' 300 70
  $graphics.FillRectangle([System.Drawing.Brushes]::White, 130, 250, 40, 90); $graphics.DrawLine($pen, 120, 270, 180, 270); $graphics.DrawLine($pen, 135, 300, 165, 300); Write-StudyLabel '9 V' 185 255
}
Draw-StudyFixture 'graph' {
  $graphics.DrawLine($pen, 140, 470, 750, 470); $graphics.DrawLine($pen, 140, 470, 140, 100); $graphics.DrawLine($pen, 140, 470, 700, 130)
  Write-StudyLabel 'Time (s)' 650 490; Write-StudyLabel 'Distance (m)' 160 50
}
Draw-StudyFixture 'biology' {
  $graphics.DrawEllipse($pen, 130, 110, 500, 350); $graphics.DrawEllipse($pen, 290, 210, 140, 120)
  Write-StudyLabel 'Nucleus' 450 210; Write-StudyLabel 'Cell membrane' 530 460
}
Draw-StudyFixture 'flowchart' {
  $graphics.DrawRectangle($pen, 300, 60, 250, 100); $graphics.DrawRectangle($pen, 300, 360, 250, 100)
  $graphics.DrawLine($pen, 425, 160, 425, 360); $graphics.DrawLine($pen, 405, 335, 425, 360); $graphics.DrawLine($pen, 445, 335, 425, 360)
  Write-StudyLabel 'Start' 365 80; Write-StudyLabel 'Process' 345 380
}
Draw-StudyFixture 'mixed' {
  Write-StudyLabel 'Ohm law: V = I x R' 50 40; $graphics.DrawRectangle($pen, 230, 180, 360, 230); Write-StudyLabel 'Resistor' 300 260
}
