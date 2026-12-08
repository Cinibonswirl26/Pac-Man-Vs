"""Emulator rig for parity checks: launch, controller pipes, per-frame memory log, screenshots, RAM snapshots.
Settings come from the environment (see config.sh): PARITY_WORK (work folder, outside the repository), PARITY_USER
(short link to its user folder, made by setup.sh), DISC (the player's own disc image). Nothing produced here goes in
the repository: the logs and RAM snapshots hold game data."""
import os, socket, struct, subprocess, threading, time, json

R = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(os.path.dirname(R)))
WORK = os.path.abspath(os.path.expanduser(os.environ.get('PARITY_WORK', '~/.cache/pmv-parity')))
if (WORK + os.sep).startswith(REPO + os.sep): raise SystemExit('PARITY_WORK must be outside the repository')
U = os.environ.get('PARITY_USER', '/tmp/pmvu')
LOG = WORK + '/log'
BIN = os.environ.get('PARITY_EMU', WORK + '/emulator/out/Binaries/dolphin-emu-nogui')
DISC = os.environ.get('DISC', '')
SOCK = U + '/MemoryWatcher/MemoryWatcher'
RAM = WORK + '/ram.bin'
REC = 0x80147AE0; RECSZ = 0xA0     # the movers' records (SPEC.md): ghost seats 0-3, Pac-Man 4


class Watch:
    """Receives one datagram per emulated frame; keeps the latest value of every watched word."""
    def __init__(self, logpath=None):
        try: os.unlink(SOCK)
        except FileNotFoundError: pass
        self.s = socket.socket(socket.AF_UNIX, socket.SOCK_DGRAM); self.s.bind(SOCK)
        self.v = {}; self.frame = 0; self.lock = threading.Lock(); self.cv = threading.Condition(self.lock)
        self.log = open(logpath, 'w') if logpath else None; self.hooks = []
        threading.Thread(target=self._run, daemon=True).start()

    def _run(self):
        while True:
            data = self.s.recv(65536).decode('ascii', 'replace').rstrip('\0').split('\n')
            with self.cv:
                for k, val in zip(data[0::2], data[1::2]):
                    if k: self.v[int(k, 16)] = int(val, 16)
                self.frame += 1
                if self.log: self.log.write(json.dumps({'f': self.frame, **{'%x' % k: v for k, v in self.v.items()}}) + '\n')
                for h in self.hooks: h(self)
                self.cv.notify_all()

    def u32(self, a): return self.v.get(a, 0)
    def f32(self, a): return struct.unpack('>f', struct.pack('>I', self.u32(a)))[0]
    def rec(self, i):
        b = REC + RECSZ * i; w0, w4, w8 = self.u32(b), self.u32(b + 4), self.u32(b + 8)
        return dict(x=w0 >> 16, y=w0 & 0xffff, tx=w4 >> 16, ty=w4 & 0xffff, dir=w8 >> 24, moving=(w8 >> 16) & 0xff,
                    queued=(w8 >> 8) & 0xff, prog=self.f32(b + 0xC))
    def wait_frames(self, n):
        with self.cv:
            end = self.frame + n
            while self.frame < end: self.cv.wait(5)
    def wait(self, cond, timeout=600):
        t = time.time()
        with self.cv:
            while not cond(self):
                if time.time() - t > timeout: return False
                self.cv.wait(1)
        return True


class Pad:
    def __init__(self, name): self.f = open(U + '/Pipes/' + name, 'w', buffering=1)
    def cmd(self, s): self.f.write(s + '\n'); self.f.flush()
    def press(self, b): self.cmd('PRESS ' + b)
    def release(self, b): self.cmd('RELEASE ' + b)
    def tap(self, b, w=None, frames=6):
        self.press(b)
        if w: w.wait_frames(frames)
        else: time.sleep(0.25)
        self.release(b)
        if w: w.wait_frames(frames)
        else: time.sleep(0.25)
    def hold(self, b):
        for d in ('D_UP', 'D_DOWN', 'D_LEFT', 'D_RIGHT'):
            if d != b: self.release(d)
        if b: self.press(b)


def xvfb():
    if subprocess.run(['pgrep', '-x', 'Xvfb'], capture_output=True).returncode:
        subprocess.Popen(['Xvfb', ':99', '-screen', '0', '1280x960x24'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        time.sleep(1.5)


def launch(disc=None, extra=(), logname='emulator'):
    disc = disc or DISC
    if not disc: raise SystemExit('set DISC to your disc image')
    subprocess.run(['pkill', '-x', 'dolphin-emu-nog']); time.sleep(1); xvfb()
    env = dict(os.environ, DISPLAY=':99', LIBGL_ALWAYS_SOFTWARE='1', PMV_RAMDUMP=RAM)
    os.makedirs(LOG, exist_ok=True); log = open(LOG + '/' + logname + '.log', 'w')
    return subprocess.Popen([BIN, '-p', 'x11', '-u', U, '-C', 'Dolphin.DSP.Backend=No Audio Output', *extra, '-e', disc],
                            env=env, stdout=log, stderr=subprocess.STDOUT)


def snap(path, crop='640x480+0+0'):
    subprocess.run('DISPLAY=:99 xwd -root -silent | convert xwd:- -crop %s +repage %s' % (crop, path), shell=True)


def ram(timeout=10):
    """A copy of main RAM (24 MB, base 0x80000000), taken at the next frame end."""
    open(RAM + '.req', 'w').close(); t = time.time()
    while os.path.exists(RAM + '.req'):
        if time.time() - t > timeout: raise TimeoutError('no RAM snapshot')
        time.sleep(0.05)
    return open(RAM, 'rb').read()


def rd32(m, a): return struct.unpack('>I', m[a - 0x80000000:a - 0x80000000 + 4])[0]
def rd16(m, a): return struct.unpack('>H', m[a - 0x80000000:a - 0x80000000 + 2])[0]
