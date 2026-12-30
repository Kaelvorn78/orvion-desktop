'use strict';

const fs = require('fs');
const { execFile } = require('child_process');

/**
 * OCR 100 % local et hors-ligne via Windows.Media.Ocr.OcrEngine (WinRT natif).
 * Zéro téléchargement, 0 Mo VRAM, supporte fr-FR / en-GB selon les packs Windows installés.
 */

const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.bmp', '.tif', '.tiff']);

function buildWinRtOcrScript(filePath) {
  const escaped = String(filePath || '').replace(/'/g, "''");
  return [
    '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
    'Add-Type -AssemblyName System.Runtime.WindowsRuntime',
    '[Windows.Storage.StorageFile,Windows.Storage,ContentType=WindowsRuntime] | Out-Null',
    '[Windows.Graphics.Imaging.BitmapDecoder,Windows.Graphics,ContentType=WindowsRuntime] | Out-Null',
    '[Windows.Media.Ocr.OcrEngine,Windows.Foundation,ContentType=WindowsRuntime] | Out-Null',
    'function Await-WinRT($op, $type) { $m = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq "AsTask" -and $_.IsGenericMethod -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -like "IAsyncOperation*" } | Select-Object -First 1; $task = $m.MakeGenericMethod($type).Invoke($null, @($op)); $task.Wait(); return $task.Result }',
    `$path = '${escaped}'`,
    '$file = Await-WinRT ([Windows.Storage.StorageFile]::GetFileFromPathAsync($path)) ([Windows.Storage.StorageFile])',
    '$stream = Await-WinRT ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])',
    '$decoder = Await-WinRT ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])',
    '$bitmap = Await-WinRT ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])',
    '$engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()',
    'if (-not $engine) { $langs = [Windows.Media.Ocr.OcrEngine]::AvailableRecognizerLanguages; if ($langs.Count -gt 0) { $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($langs[0]) } }',
    'if ($engine) { $res = Await-WinRT ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult]); if ($res -and $res.Text) { Write-Output $res.Text } }',
    '$stream.Dispose()',
    'exit 0',
  ].join('; ');
}

function extractTextFromImageWinRT(filePath, timeoutMs = 18000) {
  if (process.platform !== 'win32' || !filePath || !fs.existsSync(filePath)) {
    return Promise.resolve('');
  }
  const script = buildWinRtOcrScript(filePath);
  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', script],
      { windowsHide: true, timeout: timeoutMs, maxBuffer: 4 * 1024 * 1024 },
      (_err, stdout) => {
        resolve(String(stdout || '').replace(/\r\n/g, '\n').trim());
      }
    );
  });
}

module.exports = {
  IMAGE_EXTENSIONS,
  buildWinRtOcrScript,
  extractTextFromImageWinRT,
};
