"""Guardian bridge tests: real ASGI route, no physical OS action (dry-run only)."""
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from orvion_sense.guardian import is_paused, verify_ticket

ROOT=Path(__file__).resolve().parents[3]

class GuardianBridge(unittest.TestCase):
    def test_js_ticket_target_binding_replay_and_pause(self):
        with tempfile.TemporaryDirectory() as td:
            d=Path(td)
            script="const g=require('./src/core/guardian');console.log(g.senseTicket(process.argv[1],'lock_screen',''));"
            token=subprocess.check_output(['node','-e',script,str(d/'guardian-bridge.key')],cwd=ROOT,text=True).strip()
            self.assertFalse(verify_ticket(d,'shutdown_pc','',token))
            self.assertFalse(verify_ticket(d,'lock_screen','changed',token))
            self.assertTrue(verify_ticket(d,'lock_screen','',token))
            self.assertFalse(verify_ticket(d,'lock_screen','',token))
            (d/'guardian.json').write_text(json.dumps({'version':1,'paused':True}))
            self.assertTrue(is_paused(d))
            (d/'guardian.json').write_text('broken')
            self.assertTrue(is_paused(d))

    def test_protected_route_no_unverified_execution(self):
        from fastapi.testclient import TestClient
        from orvion_sense import server
        with tempfile.TemporaryDirectory() as td, patch.dict(os.environ,{'ORVION_DATA_DIR':td,'ORVION_CONTROL_DRY_RUN':'1'}):
            d=Path(td)
            old=server.cfg.windows_control_enabled
            server.cfg.windows_control_enabled=True
            try:
                client=TestClient(server.app)
                self.assertEqual(client.post('/api/control/execute',json={'action':'lock_screen','confirmed':False}).status_code,409)
                self.assertEqual(client.post('/api/control/execute',json={'action':'lock_screen','confirmed':True}).status_code,403)
                self.assertEqual(client.post('/api/control/execute',json={'action':'type_text','arg':'test','confirmed':True}).status_code,403)
                token=subprocess.check_output(['node','-e',"const g=require('./src/core/guardian');console.log(g.senseTicket(process.argv[1],'lock_screen',''));",str(d/'guardian-bridge.key')],cwd=ROOT,text=True).strip()
                req={'action':'lock_screen','confirmed':True}
                r=client.post('/api/control/execute',json=req,headers={'X-Orvion-Guardian':token})
                self.assertEqual(r.status_code,200)
                self.assertTrue(r.json().get('ok'))
                self.assertEqual(client.post('/api/control/execute',json=req,headers={'X-Orvion-Guardian':token}).status_code,403)
                (d/'guardian.json').write_text(json.dumps({'version':1,'paused':True}))
                self.assertEqual(client.post('/api/control/execute',json={'action':'volume_up'}).status_code,423)
                self.assertEqual(client.post('/api/gestures/release').status_code,200)
                self.assertEqual(client.get('/health').status_code,200)
            finally:
                server.cfg.windows_control_enabled=old
