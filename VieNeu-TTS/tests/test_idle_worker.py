"""Offline lifecycle checks without loading any model."""

import os
import threading
import unittest
from unittest.mock import Mock, patch

from fastapi import HTTPException

from apps.idle_worker import Worker, timeout


class WorkerTests(unittest.TestCase):
    def test_pressure_never_increases_idle_timeout(self):
        for level, expected in [(1, 60), (2, 30), (4, 8), (0, 60)]:
            with patch("apps.idle_worker.pressure", return_value=level):
                self.assertEqual(timeout(60, True), expected)
                self.assertEqual(timeout(3, True), 3)
                self.assertEqual(timeout(60, False), 60)

    def test_single_preview_expires_earlier_but_never_extends_timeout(self):
        with (
            patch.dict(
                os.environ,
                VIENEU_IDLE_SECONDS="60",
                VIENEU_ADAPTIVE="1",
                VIENEU_SINGLE_IDLE_SECONDS="15",
            ),
            patch("apps.idle_worker.pressure", return_value=1),
        ):
            worker = Worker()
            self.addCleanup(worker.shutdown)
            worker.requests = 1
            self.assertEqual(worker.idle_limit(), 15)
            with patch("apps.idle_worker.pressure", return_value=4):
                self.assertEqual(worker.idle_limit(), 8)
            worker.requests = 2
            self.assertEqual(worker.idle_limit(), 60)
            worker.requests = 1
            worker.adaptive = False
            self.assertEqual(worker.idle_limit(), 60)

    def test_idle_reaper_excludes_active_and_waiting(self):
        with (
            patch.dict(os.environ, VIENEU_IDLE_SECONDS="0"),
            patch.object(threading.Thread, "start"),
        ):
            worker = Worker()
        worker.proc = Mock()
        worker.pipe = Mock()

        def tick():
            with patch.object(worker.stopped, "wait", side_effect=[False, True]):
                worker._watch()

        worker.acquire()
        tick()
        worker.proc.wait.assert_not_called()
        worker.waiting = 1
        worker.release()
        tick()
        worker.proc.wait.assert_not_called()
        worker.waiting = 0
        tick()
        self.assertIsNone(worker.proc)
        worker.pipe.close.assert_called_once()

    def test_timeout_leaves_slot_owned_and_metadata_cold(self):
        with patch.dict(os.environ, VIENEU_QUEUE_TIMEOUT="0", VIENEU_QUEUE="1"):
            worker = Worker()
        self.addCleanup(worker.shutdown)
        self.assertTrue(worker.voices())
        self.assertIsNone(worker.proc)
        worker.acquire()
        with self.assertRaises(HTTPException) as error:
            worker.acquire()
        self.assertEqual(error.exception.status_code, 429)
        self.assertEqual((worker.active, worker.waiting), (1, 0))
        worker.release()
        self.assertIsNone(worker.proc)
