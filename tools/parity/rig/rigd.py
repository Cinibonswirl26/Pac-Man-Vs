"""Rig daemon: keeps the emulator, the memory watch and the pads open; takes commands from a fifo, one per line:
  tap <pad> <BTN> [frames]   press <pad> <BTN>   release <pad> <BTN>   hold <pad> <DIR|none>
  wait <frames>   snap <name>   ram <name>   state   log <path>|off
  steer <pad> <record> <x,y,DIR> ...   drive a mover through turns: hold DIR once record (0-3 ghosts, 4 Pac-Man) is
      heading into cell (x, y) past 4 px, or standing on it; "-,-,DIR" holds at once. Each hold is logged as
      "ok hold <pad> <DIR>" with its frame, so the sim replay sees it like any other hold. "@pad,record" in the
      list switches the mover the following turns drive, so two movers' turns can be interleaved in time order
  until <record> <x,y> [frames]   wait until the record has reached cell (x, y) (cell units, as in steer)
  untilw <hex address> <eq|ne> <hex value> [frames]   wait until a watched word equals / differs from a value
Each command's result is appended to $PARITY_WORK/rigd.out. pads: pad1 pad2 pad3 handheld.
Run it through boot.sh."""
import os, sys, time, json, shutil
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import rig

CMD = rig.WORK + '/cmd'; OUT = open(rig.WORK + '/rigd.out', 'a', buffering=1)
if not os.path.exists(CMD): os.mkfifo(CMD)
w = rig.Watch(); p = rig.launch(logname='rigd')
pads = {n: rig.Pad(n) for n in ('pad1', 'pad2', 'pad3', 'handheld')}
def say(s): OUT.write('%s f=%d %s\n' % (time.strftime('%H:%M:%S'), w.frame, s))
def state():
    return {'f': w.frame, 'recs': [w.rec(i) for i in range(5)],
            'fruit': w.u32(0x801a4114), 'freeze': w.u32(0x801a40cc), 'xstate': w.u32(0x801a3184)}
say('started')
while True:
    for line in open(CMD):
        a = line.split()
        if not a: continue
        try:
            c = a[0]
            if c == 'tap': pads[a[1]].tap(a[2], w, int(a[3]) if len(a) > 3 else 6)
            elif c == 'press': pads[a[1]].press(a[2])
            elif c == 'release': pads[a[1]].release(a[2])
            elif c == 'hold': pads[a[1]].hold(None if a[2] == 'none' else a[2])
            elif c == 'wait': w.wait_frames(int(a[1]))
            elif c == 'snap': rig.snap(rig.LOG + '/' + a[1] + '.png')
            elif c == 'ram': shutil.copy(rig.ram() and rig.RAM, rig.LOG + '/' + a[1] + '.ram')
            elif c == 'steer':
                name, i = a[1], int(a[2])
                for wp in a[3:]:
                    if wp.startswith('@'): name, i = wp[1:].split(','); i = int(i); continue
                    pad = pads[name]; x, y, d = wp.split(',')
                    if x != '-':
                        x, y = int(x) * 8, int(y) * 8
                        heading = lambda r: (r['x'] == x and r['y'] == y and r['prog'] == 0) or (r['tx'] == x and r['ty'] == y and r['prog'] >= 4)
                        if not w.wait(lambda w: heading(w.rec(i)), 300): raise TimeoutError('never reached %s' % wp)
                    pad.hold(None if d == 'none' else d); say('ok hold %s %s' % (name, d))
                continue
            elif c == 'until':
                i, (x, y) = int(a[1]), map(int, a[2].split(','))
                if not w.wait(lambda w: (lambda r: r['x'] == x * 8 and r['y'] == y * 8)(w.rec(i)), int(a[3]) / 60 if len(a) > 3 else 300): raise TimeoutError('never reached')
            elif c == 'untilw':
                adr, v = int(a[1], 16), int(a[3], 16); eq = a[2] == 'eq'
                if not w.wait(lambda w: (w.u32(adr) == v) == eq, int(a[4]) / 60 if len(a) > 4 else 300): raise TimeoutError('word never matched')
            elif c == 'state': say(json.dumps(state())); continue
            elif c == 'log':
                if w.log: w.log.close()
                w.log = None if a[1] == 'off' else open(a[1], 'w')
            elif c == 'quit': p.kill(); say('quit'); sys.exit(0)
            say('ok ' + line.strip())
        except Exception as e:
            say('ERR %s: %r' % (line.strip(), e))
