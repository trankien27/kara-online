import { execFile } from 'node:child_process';

export const usbPhonePort = 38767;
const phoneEndpoint = `tcp:${usbPhonePort}`;
const adbPath = process.env.MIC_ADB_PATH?.trim() || 'adb';

function adb(...args) {
  return new Promise((resolve, reject) => {
    execFile(adbPath, args, { timeout: 5000, windowsHide: true }, (error, stdout) => {
      if (error) reject(error);
      else resolve(stdout);
    });
  });
}

export async function listUsbPhones() {
  const output = await adb('devices', '-l');
  return output.split(/\r?\n/).flatMap((line) => {
    const [serial, state, ...details] = line.trim().split(/\s+/);
    const field = (name) => details.find((value) => value.startsWith(`${name}:`))?.slice(name.length + 1);
    const id = field('transport_id');
    if (!/^\d+$/.test(id ?? '') || !['device', 'offline', 'unauthorized'].includes(state)) return [];
    // The Windows USB backend can omit the usb: field. Network transports use a host:port or mDNS name.
    if (!field('usb') && (!/^[\w-]+$/.test(serial) || serial.startsWith('emulator-'))) return [];
    return [{ id, state, name: field('model')?.replaceAll('_', ' ') || `Android (${serial})` }];
  });
}

export function usbDiscoveryError(error) {
  return error.code === 'ENOENT'
    ? 'Máy tính chưa tìm thấy ADB. Cài Android Platform-Tools và thêm adb vào PATH hoặc đặt MIC_ADB_PATH.'
    : 'Không đọc được danh sách thiết bị USB. Kiểm tra ADB rồi thử lại.';
}

export async function forwardUsbPhone(id, localPort) {
  await adb('-t', id, 'reverse', '--no-rebind', phoneEndpoint, `tcp:${localPort}`);
}

export async function openUsbPhone(id, link) {
  const output = await adb('-t', id, 'shell', 'am', 'start', '-a', 'android.intent.action.VIEW', '-d', link);
  if (/^Error:/m.test(output)) throw new Error('Android không mở được trình duyệt.');
}

export async function closeUsbPhone(id) {
  await adb('-t', id, 'reverse', '--remove', phoneEndpoint);
}
