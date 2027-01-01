"""Writes an environment, version and build number into a compiled iPhone app, so that one compiled app serves them all.

    python3 pack-ios.py Payload/X.app staging 1.2.0 12345
    python3 pack-ios.py --test
"""
import json, pathlib, plistlib, sys

ENVIRONMENTS = json.loads((pathlib.Path(__file__).parent.parent / "environments.json").read_text("utf-8"))


def renamed(value, old, new):
    """The bundle id, also inside lists and as the start of longer ids (URL schemes, user activities)."""
    if isinstance(value, dict):
        return {k: renamed(v, old, new) for k, v in value.items()}
    if isinstance(value, list):
        return [renamed(v, old, new) for v in value]
    if isinstance(value, str) and (value == old or value.startswith(old + ".")):
        return new + value[len(old):]
    return value


def pack(app, environment, version, build):
    target, main = ENVIRONMENTS[environment], app / "Info.plist"
    old = plistlib.loads(main.read_bytes())["CFBundleIdentifier"]
    new = old + target["suffix"]
    # Extensions (none today) must carry the app's id and version, or iOS refuses to install the whole.
    for path in [main, *app.glob("PlugIns/*.appex/Info.plist")]:
        data = path.read_bytes()
        info = renamed(plistlib.loads(data), old, new)
        info |= {"CFBundleShortVersionString": version, "CFBundleVersion": build}
        if path == main:
            info |= {"CFBundleDisplayName": target["name"], "CFBundleName": target["name"]}
        path.write_bytes(plistlib.dumps(info, fmt=plistlib.FMT_BINARY if data.startswith(b"bplist") else plistlib.FMT_XML))
    # What expo-constants tells the JavaScript.
    config = app / "EXConstants.bundle" / "app.config"
    expo = renamed(json.loads(config.read_text("utf-8")), old, new)
    expo |= {"name": target["name"], "version": version}
    expo["ios"]["buildNumber"] = build
    config.write_text(json.dumps(expo, ensure_ascii=False), "utf-8")
    print(new, version, build)


def test():
    import tempfile

    for fmt in plistlib.FMT_BINARY, plistlib.FMT_XML:
        with tempfile.TemporaryDirectory() as folder:
            app = pathlib.Path(folder)
            (app / "EXConstants.bundle").mkdir()
            (app / "PlugIns/W.appex").mkdir(parents=True)
            (app / "Info.plist").write_bytes(plistlib.dumps({
                "CFBundleIdentifier": "com.x", "CFBundleExecutable": "X", "NSUserActivityTypes": ["com.x.index"],
                "CFBundleURLTypes": [{"CFBundleURLSchemes": ["x", "com.x", "com.xy"]}],
            }, fmt=fmt))
            (app / "PlugIns/W.appex/Info.plist").write_bytes(plistlib.dumps({"CFBundleIdentifier": "com.x.widget"}, fmt=fmt))
            (app / "EXConstants.bundle/app.config").write_text('{"name":"X","ios":{"bundleIdentifier":"com.x"}}')
            pack(app, "staging", "1.2.0", "7")
            data = (app / "Info.plist").read_bytes()
            info = plistlib.loads(data)
            assert data.startswith(b"bplist") == (fmt == plistlib.FMT_BINARY)
            assert info["CFBundleIdentifier"] == "com.x.staging" and info["CFBundleExecutable"] == "X"
            assert info["CFBundleDisplayName"] == ENVIRONMENTS["staging"]["name"]
            assert (info["CFBundleShortVersionString"], info["CFBundleVersion"]) == ("1.2.0", "7")
            assert info["NSUserActivityTypes"] == ["com.x.staging.index"]
            assert info["CFBundleURLTypes"][0]["CFBundleURLSchemes"] == ["x", "com.x.staging", "com.xy"]
            assert plistlib.loads((app / "PlugIns/W.appex/Info.plist").read_bytes())["CFBundleIdentifier"] == "com.x.staging.widget"
            expo = json.loads((app / "EXConstants.bundle/app.config").read_text())
            assert expo["version"] == "1.2.0" and expo["ios"]["bundleIdentifier"] == "com.x.staging"


test() if sys.argv[1:] == ["--test"] else pack(pathlib.Path(sys.argv[1]), *sys.argv[2:])
