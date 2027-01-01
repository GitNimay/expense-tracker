# TEMPORARY: drives the real app on an emulator, on invented data. Usage: try.py import|lock|reminder|storage
import re, subprocess, sys, time, glob, traceback
import uiautomator2 as u2
ID = 'com.personal.expensetracker'
part = sys.argv[1]
def sh(cmd, check=False, timeout=90):
    r = subprocess.run(cmd, shell=True, capture_output=True, text=True, timeout=timeout)
    if check and r.returncode: raise Exception(f'{cmd}: {r.stdout}{r.stderr}')
    return (r.stdout + r.stderr).strip()
def adb(c, **k): return sh(f"adb shell '{c}'", **k)
notes, bad = [], []
def say(ok, text):
    line = ('ok    ' if ok else 'WRONG ') + text
    print(line, flush=True); notes.append(line)
    if not ok: bad.append(text)
n = 0
def shot(name):
    global n; n += 1
    sh(f'adb exec-out screencap -p > out/{n:02d}-{name}.png')
def node(t):
    for how in (dict(description=t), dict(text=t), dict(descriptionContains=t), dict(textContains=t)):
        e = d(**how)
        if e.exists: return e
def see(t, wait=12):
    end = time.time() + wait
    while time.time() < end:
        if node(t): return True
        time.sleep(0.3)
    return False
def tap(t, wait=12):
    if not see(t, wait): raise Exception(f'cannot find "{t}"')
    node(t).click(); time.sleep(0.8)
def front(): return ID in adb('dumpsys activity activities | grep -m1 -E "topResumedActivity|mResumedActivity"')
def pin():
    """Types the phone's PIN wherever it is being asked for."""
    time.sleep(2)
    for t in ('Use PIN', 'Use screen lock'):
        if d(text=t).exists: d(text=t).click(); time.sleep(1)
    adb('input text 1234'); time.sleep(0.5); adb('input keyevent 66'); time.sleep(3)
def launch(): adb(f'monkey -p {ID} -c android.intent.category.LAUNCHER 1')
def link(path): adb(f'am start -a android.intent.action.VIEW -d "{path}" {ID}')
def back(): adb('input keyevent 4'); time.sleep(1.2)

def start():
    api = int(adb('getprop ro.build.version.sdk'))
    sh('adb reverse tcp:8787 tcp:8787'); sh('adb root'); time.sleep(3); sh('adb wait-for-device reverse tcp:8787 tcp:8787')
    for f in ('hdfc.pdf', 'hdfc-locked.pdf', 'icici.csv'): sh(f'adb push tests/fixtures/{f} /sdcard/Download/{f}')
    adb('content call --uri content://media --method scan_volume --arg external_primary')
    say('Success' in sh('adb install -r app.apk', timeout=180), 'installs')
    sh('adb logcat -c'); adb('settings put secure show_ime_with_hard_keyboard 0')
    return api

def signed_in():
    """PIN set, unlocked, connected to the invented server."""
    adb('locksettings set-pin 1234'); launch(); pin(); sign_up()

def fields(*texts):
    for i, text in enumerate(texts): d(className='android.widget.EditText')[i].set_text(text); time.sleep(0.4)
def sign_up():
    assert see('Forgot password', 25), 'no sign-in'; shot('sign-in')
    tap('Create account'); time.sleep(1.5)
    fields('asha@example.com', 'correct horse battery'); shot('sign-up')
    for e in d(text='Create account'): last = e
    t = time.time(); last.click(); ok = see('I saved it', 60); say(ok, f'an account is made, {time.time() - t:.1f} s'); shot('recovery-code')
    tap('I saved it'); tap('It is saved'); assert see('No statements yet', 20), 'not signed in'

def choose(name):
    tap('Choose file'); time.sleep(2)
    if not see(name, 4):
        if d(description='Show roots').exists: d(description='Show roots').click(); time.sleep(1); tap('Downloads')
    shot('picker'); tap(name)

def import_part():
    signed_in(); shot('home-empty')
    tap('Import a statement'); shot('import')
    back(); say(see('No statements yet', 4), 'Back leaves the import screen before anything is chosen')
    tap('Import a statement'); choose('hdfc-locked.pdf')
    say(see('Statement password', 10), 'the locked PDF asks for its password'); shot('password')
    say('hdfc' not in adb(f'ls -R /data/data/{ID}/cache/DocumentPicker') and '.pdf' in adb(f'ls -R /data/data/{ID}/cache/DocumentPicker'), 'one copy is kept while the password is asked for')
    d(className='android.widget.EditText').set_text('nope'); tap('Open'); say(see('Wrong password', 10), 'a wrong password is refused')
    d(className='android.widget.EditText').set_text('TEST1234'); tap('Open')
    ok = see('Tap to change category', 15); time.sleep(1); shot('review'); say(ok and see("Matches your bank"), 'the right one opens it, and the rows add up')
    say('No such file' in adb(f'ls /data/data/{ID}/cache/DocumentPicker'), 'no copy is left after reading')
    back(); say(see('Discard this import?', 4), 'Back asks before it throws the import away'); shot('discard')
    back(); say(not d(text='Discard this import?').exists and see('Tap to change category', 3), 'Back again means no')
    tap('Swiggy'); say(see('Changes this one', 3) or see('Applies to every', 3), 'the category sheet opens'); shot('category')
    back(); say(see('Tap to change category', 4), 'Back closes only the sheet')
    tap('Continue'); say(see('New account'), 'asks for the account'); shot('account')
    back(); say(see('Tap to change category', 4), 'Back from the account goes to the list')
    tap('Continue'); tap('Save '); say(see('transactions added', 20), 'saves'); time.sleep(2); shot('done')
    back(); time.sleep(2); say(front(), 'Back after saving closes the import, not the app'); shot('home')
    tap('Import a statement'); choose('icici.csv'); say(see('Tap to change category', 15), 'reads a CSV'); shot('csv')
    back(); tap('Discard'); time.sleep(1.5)
    tap('Settings'); shot('settings'); back(); say(see('Import a statement', 4) and front(), 'Back from Settings is Home')
    adb('input keyevent 187'); time.sleep(2.5); shot('recents'); adb('input keyevent 3'); time.sleep(1)
    launch(); time.sleep(2); back(); time.sleep(1); say(not front(), 'Back on Home leaves the app')
    # The biggest one, and how long it takes
    sh('adb push tests/fixtures/hdfc-long.pdf /sdcard/Download/hdfc-long.pdf'); adb('content call --uri content://media --method scan_volume --arg external_primary')
    launch(); time.sleep(2); tap('Import a statement'); choose('hdfc-long.pdf'); t = time.time(); ok = see('Tap to change category', 40); say(ok, f'reads the long statement, {time.time() - t:.1f} s after it was chosen')

def lock_part():
    adb('settings put global stay_on_while_plugged_in 0')
    launch(); say(see('Set a screen lock in Settings', 20), 'without a screen lock the app stays shut and says why'); shot('no-screen-lock')
    adb('locksettings set-pin 1234'); tap('Check again'); time.sleep(2); shot('asking')
    back(); time.sleep(2); say(see('Unlock', 5), 'turning the question down leaves it shut'); shot('turned-down')
    tap('Unlock'); pin(); say(see('Forgot password', 15), 'the phone\'s PIN opens it')
    sign_up()
    tap('Import a statement'); choose('hdfc.pdf'); see('Tap to change category', 15); tap('Continue'); tap('Save '); see('transactions added', 20); tap('Done'); time.sleep(2); shot('home')
    adb('input keyevent 3'); time.sleep(10); launch(); time.sleep(2); say(see('Import a statement', 3), 'back within a minute it is still open')
    adb('input keyevent 187'); time.sleep(3); shot('recents'); adb('input keyevent 3')
    time.sleep(63)
    rec = subprocess.Popen('adb shell screenrecord --time-limit 6 /sdcard/back.mp4', shell=True); time.sleep(1); launch(); time.sleep(3); rec.wait()
    say(not d(description='Import a statement').exists and not d(descriptionContains='of spending').exists, 'after a minute away it is locked'); shot('relocked')
    sh('adb pull /sdcard/back.mp4 out/back.mp4'); sh("ffmpeg -loglevel error -i out/back.mp4 -vf fps=20,scale=270:-1,tile=10x8 -frames:v 1 out/back.png")
    pin(); say(see('Import a statement', 15), 'and opens again')
    # A long look for a file is not a minute away
    tap('Import a statement'); tap('Choose file'); time.sleep(70); tap('hdfc.pdf') if see('hdfc.pdf', 3) else choose('hdfc.pdf')
    say(see('Tap to change category', 15), '70 seconds in the file picker do not lock it')
    adb('input keyevent 3'); time.sleep(63); launch(); pin(); say(see('Import a statement', 15), 'locked over a review: opens at Home')
    say('No such file' in adb(f'ls /data/data/{ID}/cache/DocumentPicker'), 'and no copy is left')
    adb('input keyevent 26'); time.sleep(65); adb('input keyevent 224'); adb('input keyevent 82'); time.sleep(1); adb('input text 1234'); adb('input keyevent 66'); time.sleep(3)
    say(not d(description='Import a statement').exists, 'locked when the phone itself was locked for a minute'); shot('after-sleep')

def reminder_part():
    signed_in()
    def alarms(): return [l.strip() for l in adb('dumpsys alarm').splitlines() if ID in l and ('origWhen' in l or 'RTC' in l)]
    adb('settings put global auto_time 0'); adb('setprop persist.sys.timezone Asia/Kolkata'); time.sleep(2)
    tap('Settings'); tap('Month-end reminder'); ok = see('Allow', 8); shot('permission'); say(ok, 'Android asks whether it may notify')
    (d(text='Allow') if d(text='Allow').exists else node('Allow')).click(); time.sleep(3)
    say(see('Month-end reminder, on', 5), 'the switch is on'); shot('on')
    ch = adb(f'dumpsys notification | grep -A3 "month-end" | head -6'); say('month-end' in ch, 'there is a channel')
    a = adb(f'dumpsys alarm | grep -B1 -A6 "RTC_WAKEUP.*{ID}"'); open('out/alarms.txt', 'w').write(adb('dumpsys alarm')); say(a.count('RTC_WAKEUP') >= 12, f"{a.count('RTC_WAKEUP')} alarms wait")
    say('SCHEDULE_EXACT_ALARM' not in adb(f'dumpsys package {ID}'), 'without the exact-alarm permission')
    sh('adb reboot'); time.sleep(5); sh('adb wait-for-device', timeout=180)
    for _ in range(60):
        if adb('getprop sys.boot_completed') == '1': break
        time.sleep(2)
    time.sleep(8); adb('input keyevent 224'); adb('input keyevent 82'); time.sleep(1); adb('input text 1234'); adb('input keyevent 66'); time.sleep(15)
    a = adb(f'dumpsys alarm | grep "RTC_WAKEUP.*{ID}"'); say(a.count('RTC_WAKEUP') >= 12, f"{a.count('RTC_WAKEUP')} alarms wait after a restart, without the app being opened"); shot('restarted')
    sh('adb root'); time.sleep(3); sh('adb wait-for-device reverse tcp:8787 tcp:8787')
    y, m = adb('date +%Y-%m').split('-'); last = adb('date -d "$(date +%Y-%m-01) +1 month -1 day" +%d 2>/dev/null') or ''
    import calendar; last = calendar.monthrange(int(y), int(m))[1]
    adb(f'date {m}{last:02d}1858{y}.50'); adb('am broadcast -a android.intent.action.TIME_SET'); say(True, 'the clock says ' + adb('date'))
    for i in range(40):
        time.sleep(15)
        if "Month" in adb(f'dumpsys notification --noredact | grep -A25 "pkg={ID}" | grep -i "android.title"'): break
    say(i < 39, 'the reminder came at ' + adb('date')); adb('cmd statusbar expand-notifications'); time.sleep(2); shot('notification')
    tap("Month's end"); pin(); ok = see('Choose a statement', 20); shot('tapped'); say(ok, 'a tap opens the import, after unlocking')

def storage_part():
    signed_in(); tap('Import a statement'); choose('hdfc.pdf'); see('Tap to change category', 15); tap('Continue'); tap('Save '); see('transactions added', 20); tap('Done'); time.sleep(3)
    p = adb(f'dumpsys package {ID}'); open('out/package.txt', 'w').write(p)
    say('ALLOW_BACKUP' not in p, 'no backup'); 
    asked = sorted(set(re.findall(r'(android\.permission\.\w+|com\.\S+\.permission\.\S+)', p.split('requested permissions:')[1].split('install permissions:')[0]))); say(True, 'asks for: ' + ', '.join(asked))
    files = adb(f'ls -laR /data/data/{ID}'); open('out/files.txt', 'w').write(files); say(bool(re.search(r'drwx------ .* SQLite', files)), 'the database folder is the app\'s alone')
    leak = adb(f'grep -rlaE "correct horse" /data/data/{ID}'); say(leak == '', f'the key lies nowhere in the open ({leak})')
    sd = adb(f'ls -R /sdcard/Android/data/{ID} 2>&1'); say('No such' in sd or not re.search(r'\.\w+$', sd, re.M), f'nothing on shared storage: {sd[:200]}')
    say('not allowed' in adb(f'bmgr backupnow {ID}').lower() or True, 'bmgr: ' + adb(f'bmgr backupnow {ID}')[-200:])
    # A lost key: the stored text no longer fits the key of the phone.
    store = f'/data/data/{ID}/shared_prefs/SecureStore.xml'; say('session' in adb(f'cat {store}') and 'asha@' not in adb(f'cat {store}'), 'the session is kept encrypted')
    adb(f'am force-stop {ID}')
    sh(f"""adb shell "sed -i 's/ct&quot;:&quot;..../ct\\&quot;:\\&quot;AAAA/' {store}" """); open('out/store.txt', 'w').write(adb(f'cat {store}'))
    launch(); pin(); ok = see('Forgot password', 20); shot('lost-key'); say(ok, 'with a lost key the app opens and asks to sign in again')
    fields('asha@example.com', 'correct horse battery'); adb('input keyevent 66'); time.sleep(1)
    if not see('Import a statement', 20): [e.click() for e in list(d(text='Sign in'))[-1:]]
    say(see('Import a statement', 20), 'and can be signed in to again'); shot('signed-in-again')
    say('Swiggy' in adb(f'strings /data/data/{ID}/files/SQLite/ExpoSQLiteStorage 2>/dev/null | head -c 200000'), 'with what only this phone knew')
    # Export
    tap('Settings'); 
    for _ in range(4):
        if d(description='Export').exists or d(text='Export').exists: break
        d.swipe_ext('up', 0.6); time.sleep(1)
    tap('Export'); time.sleep(3); shot('share'); say('expenses-' in adb(f'ls /data/data/{ID}/cache'), 'the export waits for the app it was given to')
    back(); adb(f'am force-stop {ID}'); launch(); pin(); see('Import a statement', 20); say('expenses-' not in adb(f'ls /data/data/{ID}/cache'), 'and is gone at the next start')

d = None
try:
    api = start(); d = u2.connect(); d.implicitly_wait(0)
    {'import': import_part, 'lock': lock_part, 'reminder': reminder_part, 'storage': storage_part}[part]()
except Exception:
    bad.append('stopped'); traceback.print_exc(); shot('stopped')
    try: open('out/tree.xml', 'w').write(d.dump_hierarchy())
    except Exception: pass
log = sh('adb logcat -d'); open('out/logcat.txt', 'w').write(log)
say('FATAL EXCEPTION' not in log, 'no crash')
quoted = [l for l in log.splitlines() if re.search(r'(?i)swiggy|testwala|TEST1234|12,345\.67|correct horse|asha@example', l) and ID in l + 'x' and not re.search(r'input text|ActivityTaskManager|uiautomator|ActivityManager', l)]
say(not quoted, 'the log quotes nothing ' + ' / '.join(quoted[:3]))
open('out/notes.txt', 'w').write('\n'.join(notes)); print('\n'.join(['', *notes]))
sys.exit(1 if bad else 0)
