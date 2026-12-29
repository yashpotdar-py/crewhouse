// Puts one file or folder in the Recycle Bin of Windows, so that a deletion can be taken back.
//   node gates/bin.mjs <full path>
// The lock asks the user before every use. What the bin would not keep is left where it is.
import fs from 'node:fs'; import path from 'node:path'; import { spawnSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';

export function measure(p, most = 200_000) {
  const all = { files: 0, bytes: 0, long: false, links: 0, more: false };
  const todo = [p];
  while (todo.length) {
    const x = todo.pop(), s = fs.lstatSync(x); if (x.length > 250) all.long = true;
    if (s.isSymbolicLink()) { all.links++; continue; }
    if (s.isDirectory()) { for (const n of fs.readdirSync(x)) todo.push(path.join(x, n)); continue; }
    all.files++; all.bytes += s.size; if (all.files >= most) { all.more = true; break; }
  }
  return all;
}
export const words = m => `${m.more ? 'more than ' : ''}${m.files} file${m.files === 1 ? '' : 's'}, ${m.bytes < 1e6 ? `${Math.ceil(m.bytes / 1000)} KB` : `${Math.round(m.bytes / 1e6)} MB`}`;

// The path travels as an environment variable, so nothing in a name can become a command. No windows are opened, not even for errors.
const PS = String.raw`$ErrorActionPreference = 'Stop'; $p = $env:BIN_PATH; $size = [double]$env:BIN_BYTES
$root = [IO.Path]::GetPathRoot($p)
if ((New-Object IO.DriveInfo $root).DriveType -ne 'Fixed') { 'NO this drive has no Recycle Bin'; exit }
$id = [regex]::Match((Get-CimInstance Win32_Volume | Where-Object { $_.Name -eq $root }).DeviceID, '\{.*\}').Value
$k = Get-ItemProperty -LiteralPath "HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\BitBucket\Volume\$id" -ErrorAction SilentlyContinue
if ($k -and $k.NukeOnDelete -eq 1) { 'NO the Recycle Bin is switched off on this drive'; exit }
if ($k -and $k.MaxCapacity -and $size -gt $k.MaxCapacity * 1MB) { 'NO it is larger than the Recycle Bin'; exit }
Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public static class Bin { [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct Op { public IntPtr w; public uint f; public string from; public string to; public ushort flags; public bool aborted; public IntPtr map; public string title; } [DllImport("shell32.dll", CharSet = CharSet.Unicode)] static extern int SHFileOperationW(ref Op o); public static int Send(string p) { var o = new Op { f = 3, from = p + "\0\0", flags = 0x454 }; int r = SHFileOperationW(ref o); return r != 0 ? r : o.aborted ? -1 : 0; } }'
$r = [Bin]::Send($p)
if ($r -ne 0) { "NO Windows refused (code $r); perhaps a file in it is open"; exit }
$bin = Join-Path $root ('$Recycle.Bin\' + [Security.Principal.WindowsIdentity]::GetCurrent().User.Value)
$found = Get-ChildItem -LiteralPath $bin -Force -Filter '$I*' | Sort-Object LastWriteTime -Descending | Select-Object -First 200 | Where-Object { $b = [IO.File]::ReadAllBytes($_.FullName); $b.Length -gt 28 -and [Text.Encoding]::Unicode.GetString($b, 28, $b.Length - 28).TrimEnd([char]0) -eq $p } | Select-Object -First 1
if ($found) { 'YES' } else { 'GONE' }`;

export function bin(given) {
  if (process.platform !== 'win32') return 'NO this works on Windows only';
  if (!given || !path.isAbsolute(given)) return 'NO give one full path';
  const p = path.resolve(given); let s; try { s = fs.lstatSync(p); } catch { return `NO there is nothing at ${p}`; }
  if (s.isSymbolicLink()) return 'NO this is a link to another place';
  const m = measure(p);
  if (m.more) return 'NO it holds too many files to look through';
  if (m.long) return 'NO it holds paths too long for the Recycle Bin';
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(PS, 'utf16le').toString('base64')], { encoding: 'utf8', windowsHide: true, timeout: 90_000, env: { ...process.env, BIN_PATH: p, BIN_BYTES: String(m.bytes) } });
  const out = (r.stdout || '').trim().split('\n').pop()?.trim() || `NO it could not be tried (${(r.stderr || r.error?.message || 'no answer').replace(/\s+/g, ' ').slice(0, 160)})`;
  if (out === 'YES' && !fs.existsSync(p)) return `In the Recycle Bin: ${p} (${words(m)}). It can be restored from there until the bin is emptied.`;
  if (!fs.existsSync(p)) return `Gone from ${p}, but not found in the Recycle Bin. Say so plainly: it may be gone for good.`;
  return out.startsWith('NO') ? out : 'NO part of it is still there';
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const out = process.argv.length === 3 ? bin(process.argv[2]) : 'NO give one full path, one thing at a time';
  if (out.startsWith('NO ')) { console.error(`Nothing was removed: ${out.slice(3)}.`); process.exit(1); } console.log(out);
}
