import os
import sys
import tempfile

# configure a throwaway DB + secret before the app imports settings
_tmp = tempfile.mkdtemp()
os.environ.setdefault("DATABASE_URL", f"sqlite:///{_tmp}/test.db")
os.environ.setdefault("JWT_SECRET", "test-secret")
# The suite exercises the demo people/workflows; production-like runs are clean.
os.environ.setdefault("SEED_DEMO", "true")

BACKEND = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if BACKEND not in sys.path:
    sys.path.insert(0, BACKEND)