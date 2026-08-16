import unittest
import os
import sys
import json

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))
import bridge

FIXTURE = os.path.join(
    os.path.dirname(__file__),
    'fixtures',
    'wireguard-parser-cases.json',
)


class TestSharedWireguardParserFixture(unittest.TestCase):
    """
    Cross-parser contract test: this Python test and the TypeScript
    tests/shared_fixture.test.ts consume the EXACT same fixture corpus
    (tests/fixtures/wireguard-parser-cases.json).

    Python's `parse_endpoint` and TypeScript's `getAnnounceEndpointResult` agree
    on the Endpoint host/family/validity for every shared case. The two
    documented responsibility differences are:
      - `missing-forwarding-port`: TS additionally requires the # VPNPort
        comment (it builds the announce endpoint), Python only parses the
        Endpoint line (dashboard display).
      - IPv6 `allow-ipv6` policy is a TS-only concern.
    """

    def setUp(self):
        with open(FIXTURE) as f:
            self.cases = json.load(f)

    def test_parse_endpoint_matches_shared_corpus(self):
        for case in self.cases:
            with self.subTest(name=case['name']):
                result = bridge.parse_endpoint(case['config'])
                expected = case['expected']
                if not expected['endpointValid']:
                    self.assertIsNone(result, case['name'])
                else:
                    self.assertIsNotNone(result, case['name'])
                    self.assertEqual(
                        result['host'],
                        expected['endpointHost'],
                        case['name'],
                    )
                    self.assertEqual(
                        result['family'],
                        expected['endpointFamily'],
                        case['name'],
                    )

    def test_forwarding_port_parse_matches_shared_corpus(self):
        """
        Python's extract_vpn_port must agree with the corpus forwarding port.
        Note: extract_vpn_port returns DEFAULT_VPN_PORT (9735) when the
        forwarding-port comment is absent; that responsibility divergence is
        documented and covered by test_extract_vpn_port_missing_defaults.
        """
        for case in self.cases:
            with self.subTest(name=case['name']):
                port = bridge.extract_vpn_port(case['config'])
                expected = case['expected']['forwardingPort']
                if expected is None or not (1 <= expected <= 65535):
                    # No forwarding-port comment, or a raw value outside
                    # 1..65535: Python's range-validating extract_vpn_port
                    # falls back to DEFAULT_VPN_PORT (documented divergence;
                    # the corpus stores the raw comment value).
                    self.assertEqual(port, bridge.DEFAULT_VPN_PORT, case['name'])
                else:
                    self.assertEqual(port, expected, case['name'])


if __name__ == '__main__':
    unittest.main()
