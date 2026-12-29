import pathlib, unittest
S = pathlib.Path(__file__).resolve().parents[1].joinpath('schema.sql').read_text()
class CatalogView(unittest.TestCase):
    def test_no_security_definer_view(self):
        self.assertNotIn('security_invoker = false', S)
        self.assertIn('create or replace view catalog with (security_invoker = true)', S)
    def test_checked_function_safe_columns(self):
        self.assertIn('create or replace function catalog_rows()', S)
        self.assertIn("role in ('cafe','merchant','admin')", S)
        self.assertIn('revoke all on function catalog_rows() from public, anon', S)
        self.assertIn('p.stock > 0 and p.is_active', S)
    def test_anon_no_grant(self):
        self.assertIn('revoke all on catalog from public, anon', S)
if __name__ == '__main__':
    unittest.main()
