"""Recognise video files by their bytes; the browser's file name and type are not trusted."""
import os
import struct

_WEB_CODECS = (b'avc1', b'avc3', b'vp09', b'vp08', b'av01')
_MOOV_READ_LIMIT = 64 * 1024 * 1024


def _find_moov(fh, size):
    """Walk the top-level MP4 boxes and return the index box, or b'' when there is none."""
    pos = 0
    while pos + 8 <= size:
        fh.seek(pos)
        header = fh.read(16)
        if len(header) < 8:
            break
        box_size, kind = struct.unpack('>I4s', header[:8])
        if box_size == 1 and len(header) == 16:
            box_size = struct.unpack('>Q', header[8:16])[0]
        elif box_size == 0:
            box_size = size - pos
        if box_size < 8:
            break
        if kind == b'moov':
            fh.seek(pos)
            return fh.read(min(box_size, _MOOV_READ_LIMIT))
        pos += box_size
    return b''


def inspect_video(path):
    """
    Return {'ext', 'content_type', 'limited_support'}, or None when the file is not a
    complete MP4/MOV/WebM. `limited_support` marks codecs (HEVC, ProRes…) that many
    browsers cannot play.
    """
    size = os.path.getsize(path)
    with open(path, 'rb') as fh:
        head = fh.read(4096)
        if head[:4] == b'\x1a\x45\xdf\xa3' and b'webm' in head:
            return {'ext': '.webm', 'content_type': 'video/webm', 'limited_support': False}
        if head[4:8] in (b'ftyp', b'moov', b'mdat', b'wide', b'free', b'skip'):
            moov = _find_moov(fh, size)
            if not moov or b'vide' not in moov:
                return None
            # MOV shares the MP4 container; .mp4 makes web servers send a type browsers accept.
            return {
                'ext': '.mp4',
                'content_type': 'video/mp4',
                'limited_support': not any(codec in moov for codec in _WEB_CODECS),
            }
    return None
