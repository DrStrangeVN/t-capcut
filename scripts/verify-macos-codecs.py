"""Exercise packaged Metal exports through MCP and inspect the actual bitstreams."""

import json
import os
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory


def verify(bundle):
    resources = bundle.resolve() / 'Contents/Resources'
    source = resources / 'studio-dist/template-previews/tpl_story_room.mp4'
    with TemporaryDirectory(prefix='tcapcut-codecs-') as tmp:
        env = dict(os.environ, TCAPCUT_DATA_DIR=tmp, TCAPCUT_SKIP_RUNTIME_FILE='1',
                   TCAPCUT_SECURITY_DIR=tmp + '/security', TCAPCUT_PRESETS_ASSETS=str(resources / 'presets-assets'),
                   TCAPCUT_VISION_BIN=str(resources / 'native/bin/tcapcut-vision'))
        env.pop('TCAPCUT_NODE_BRIDGE_URL', None)

        def call(tool, **args):
            request = dict(id=1, jsonrpc='2.0', method='tools/call',
                           params=dict(name='tcapcut_' + tool, arguments=args))
            result = subprocess.run([resources / 'native/bin/tcapcut-engine-rs', 'mcp-stdio', '--data-dir', tmp],
                                    env=env, input=json.dumps(request) + '\n', capture_output=True,
                                    text=True, check=True, timeout=120)
            response = json.loads(result.stdout)['result']
            if response.get('isError'):
                raise RuntimeError(response['content'][0]['text'])
            return response.get('structuredContent') or json.loads(response['content'][0]['text'])

        project = call('create_project', name='Codec validation', fps=24)['projectId']
        call('import_media', projectId=project, filePath=str(source))
        for codec in ['h264', 'hevc', 'prores']:
            result = call('render_project', projectId=project, mode='native-metal',
                          codec=codec, width=360, height=640, fps=24)
            path = Path(result['outputPath'])
            expected_ext = '.mov' if codec == 'prores' else '.mp4'
            metadata = json.loads(subprocess.check_output([
                'ffprobe', '-v', 'error', '-show_streams', '-of', 'json', path]))
            video = next(s for s in metadata['streams'] if s['codec_type'] == 'video')
            if (path.suffix != expected_ext or video['codec_name'] != codec or
                    (video['width'], video['height']) != (360, 640) or int(video['nb_frames']) < 1):
                raise ValueError((codec, path.name, video))
            subprocess.run(['ffmpeg', '-v', 'error', '-xerror', '-i', path, '-f', 'null', '-'],
                           check=True, timeout=120)
            print(codec, path.suffix, video['profile'], video['nb_frames'], 'frames decoded')


if __name__ == '__main__':
    verify(Path(sys.argv[1] if len(sys.argv) > 1 else 'dist/T-CapCut.app'))
