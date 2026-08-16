import unittest
import json
import os
import re
import sys

# Add the parent directory to sys.path
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))


class TestVersionConsistency(unittest.TestCase):
    """FIX-PLAN #12 - version authority must not drift.

    There is one canonical StartOS package version, declared in
    startos/versions/current.ts. Secondary metadata (version.json, and the npm
    base version in package.json) must agree with it. version.json is generated
    from current.ts at build time, so a committed drift here indicates a build
    or release metadata regression.
    """

    def test_version_json_matches_canonical(self):
        canonical = self._canonical_version()
        with open(os.path.join(ROOT, 'version.json')) as f:
            data = json.load(f)
        self.assertEqual(data['version'], canonical)

    def test_package_json_base_matches_canonical_base(self):
        canonical = self._canonical_version()
        base = canonical.split(':')[0]
        with open(os.path.join(ROOT, 'package.json')) as f:
            pkg = json.load(f)
        self.assertEqual(pkg['version'], base)

    def test_canonical_version_has_valid_shape(self):
        canonical = self._canonical_version()
        # StartOS <version>:<revision> shape, e.g. 0.4.0:2
        m = re.match(r'^\d+\.\d+\.\d+:\d+$', canonical)
        self.assertIsNotNone(m, f'canonical version has invalid shape: {canonical}')

    def _canonical_version(self):
        with open(os.path.join(ROOT, 'startos/versions/current.ts')) as f:
            content = f.read()
        m = re.search(r"version:\s*['\"]([^'\"]+)['\"]", content)
        self.assertIsNotNone(m, 'could not parse version from current.ts')
        return m.group(1)


if __name__ == '__main__':
    unittest.main()
