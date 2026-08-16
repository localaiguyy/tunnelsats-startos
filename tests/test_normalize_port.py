import unittest
import os
import sys
import json
from unittest.mock import patch, MagicMock

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))
import bridge


class TestNormalizePort(unittest.TestCase):
    def test_accepts_valid_int(self):
        self.assertEqual(bridge.normalize_port(24556), 24556)
        self.assertEqual(bridge.normalize_port(1), 1)
        self.assertEqual(bridge.normalize_port(65535), 65535)

    def test_accepts_valid_numeric_string(self):
        self.assertEqual(bridge.normalize_port('24556'), 24556)
        self.assertEqual(bridge.normalize_port(' 1 '), 1)
        self.assertEqual(bridge.normalize_port('65535'), 65535)

    def test_rejects_zero(self):
        self.assertIsNone(bridge.normalize_port(0))
        self.assertIsNone(bridge.normalize_port('0'))

    def test_rejects_negative(self):
        self.assertIsNone(bridge.normalize_port(-1))
        self.assertIsNone(bridge.normalize_port('-5'))

    def test_rejects_above_65535(self):
        self.assertIsNone(bridge.normalize_port(65536))
        self.assertIsNone(bridge.normalize_port('65536'))

    def test_rejects_floats(self):
        self.assertIsNone(bridge.normalize_port(24556.0))
        self.assertIsNone(bridge.normalize_port('24556.0'))

    def test_rejects_objects_and_lists(self):
        self.assertIsNone(bridge.normalize_port({'port': 24556}))
        self.assertIsNone(bridge.normalize_port([24556]))

    def test_rejects_garbage_strings(self):
        self.assertIsNone(bridge.normalize_port('abc'))
        self.assertIsNone(bridge.normalize_port(''))
        self.assertIsNone(bridge.normalize_port('   '))

    def test_rejects_booleans(self):
        self.assertIsNone(bridge.normalize_port(True))
        self.assertIsNone(bridge.normalize_port(False))

    def test_rejects_none(self):
        self.assertIsNone(bridge.normalize_port(None))


class TestLazySyncVpnPortValidation(unittest.TestCase):
    def _run_lazy_sync_with_response(self, response_body):
        mock_response = MagicMock()
        mock_response.status = 200
        mock_response.read.return_value = json.dumps(response_body).encode('utf-8')
        mock_response.__enter__ = lambda s: s
        mock_response.__exit__ = MagicMock(return_value=False)

        with patch('urllib.request.urlopen', return_value=mock_response), \
             patch('bridge.atomic_write_json') as mock_write:
            bridge.lazy_sync('mock_pubkey_123')

        # Return the metadata object that would have been persisted.
        calls = mock_write.call_args_list
        return calls[-1].args[1] if calls else None

    def test_accepts_valid_remote_vpn_port(self):
        meta = self._run_lazy_sync_with_response({'vpn_port': 24556})
        self.assertEqual(meta['vpnPort'], 24556)

    def test_rejects_malformed_remote_vpn_port(self):
        # Malformed/garbage remote vpn_port must not be stored.
        meta = self._run_lazy_sync_with_response({'vpn_port': 'garbage'})
        self.assertNotIn('vpnPort', meta)

    def test_rejects_out_of_range_remote_vpn_port(self):
        meta = self._run_lazy_sync_with_response({'vpn_port': 0})
        self.assertNotIn('vpnPort', meta)
        meta2 = self._run_lazy_sync_with_response({'vpn_port': 65536})
        self.assertNotIn('vpnPort', meta2)


if __name__ == '__main__':
    unittest.main()
