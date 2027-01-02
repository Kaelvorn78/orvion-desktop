"""Isolated Windows application policy tests; never launch any real application."""
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from orvion_sense import windows_control as wc


class RegisteredAppVoiceTest(unittest.TestCase):
    def test_exact_french_and_english_commands(self):
        for phrase, expected in {
            'Orvi, ouvre Outlook': 'outlook',
            'Lance Microsoft Word': 'word',
            'Ouvre Excel': 'excel',
            'Ouvre PowerPoint': 'powerpoint',
            'Ouvre Google Chrome': 'chrome',
            'Open Firefox': 'firefox',
            'Orvi, ouvre mes fichiers': 'explorer',
            'Orvion, ouvre la calculatrice': 'calc',
        }.items():
            self.assertEqual(wc.parse_voice_command(phrase), {'action': 'open_app', 'arg': expected})

    def test_denial_and_questions(self):
        self.assertIsNone(wc._registered_app_intent('Ouvre Outlook.exe /argument'))
        self.assertIsNone(wc._registered_app_intent('Ouvre Word et exécute ce script'))
        self.assertIsNone(wc.parse_voice_command('Ne redémarre pas mon PC'))
        self.assertIsNone(wc.parse_voice_command('Comment éteins le PC'))
        with self.assertRaises(ValueError):
            wc.execute_action('open_app', 'custom.exe', dry_run=True)

    def test_dry_run_never_claims_actual_launch(self):
        with patch.object(wc, '_spawn_detached') as spawn:
            res=wc.execute_action('open_app','outlook',dry_run=True)
            self.assertTrue(res['ok'])
            self.assertFalse(res['executed'])
            self.assertTrue(res['dry_run'])
            spawn.assert_not_called()

    def test_missing_app_is_reported_as_failure(self):
        with patch.object(wc.sys,'platform','win32'), patch.object(wc,'_find_registered_app',return_value=None), patch.object(wc,'_spawn_detached') as spawn:
            res=wc.execute_action('open_app','chrome')
            self.assertFalse(res['ok'])
            self.assertFalse(res['executed'])
            spawn.assert_not_called()

    def test_registered_app_uses_only_resolved_executable(self):
        with patch.object(wc.sys,'platform','win32'), patch.object(wc,'_find_registered_app',return_value=['C:\\Example\\WINWORD.EXE']), patch.object(wc,'_spawn_detached') as spawn:
            res=wc.execute_action('open_app','word')
            self.assertTrue(res['ok'])
            spawn.assert_called_once_with(['C:\\Example\\WINWORD.EXE'])

    def test_offline_policy_distinguishes_browser_from_local_office(self):
        for act,arg in [('edge_search','weather'),('edge_open',''),('open_app','chrome'),('open_app','firefox')]:
            self.assertTrue(wc.is_network_control(act,arg))
        self.assertFalse(wc.is_network_control('open_app','word'))

    def test_existing_sensitive_actions_still_require_confirmation(self):
        for action in ('shutdown_pc','restart_pc','lock_screen','window_close','paste','cut','undo','redo','save_file','press_enter','type_text'):
            res=wc.execute_action(action,confirmed=False,dry_run=True)
            self.assertTrue(res['needs_confirmation'])
            self.assertFalse(res['executed'])


if __name__ == '__main__':
    unittest.main()
