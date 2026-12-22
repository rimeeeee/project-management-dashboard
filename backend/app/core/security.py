"""
로그인과 권한.

계정마다 아이디 · 비밀번호로 들어옵니다. 이 파일이 하는 일은 네 가지입니다.
  1) 비밀번호 해시 만들기 · 맞는지 확인 (argon2)
  2) 통과했다는 사실을 서명된 쿠키에 담아 두고, 이후 요청에서 확인
  3) 요청마다 '누가 · 어느 팀 자료를 · 고칠 수 있는지' 를 정리해 넘겨주기
  4) 고칠 수 없는 사람의 저장 요청 막기

권한은 화면에서 버튼을 숨기는 것과 별개로 여기서 다시 확인합니다.
화면의 버튼은 마음만 먹으면 되살릴 수 있기 때문입니다.
"""
from __future__ import annotations

import hashlib
import secrets
import time
from dataclasses import dataclass, field

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError, VerifyMismatchError
from fastapi import Depends, HTTPException, Request, Response, status
from itsdangerous import BadSignature, SignatureExpired, URLSafeTimedSerializer
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.db.session import get_db
from app.models import Team, User

COOKIE_NAME = "bizdash_session"
# v1 은 '비밀번호 한 개' 시절의 쿠키입니다. 소금을 바꿔 그때 쿠키가 통하지 않게 합니다.
_SALT = "bizdash.session.v2"

ROLES = ("member", "manager", "admin")
ROLE_LABEL = {"member": "팀원", "manager": "담당자", "admin": "관리자"}

# 이만큼 연달아 틀리면 계정을 잠급니다.
MAX_FAILS = 5
# 관리자 계정은 영영 잠그지 않고 이만큼만 쉬게 합니다(풀어 줄 사람이 없어지므로).
ADMIN_LOCK_MINUTES = 15

_hasher = PasswordHasher()
# 없는 아이디로 시도해도 있는 아이디와 걸리는 시간이 비슷하도록 견줘 보는 해시.
# 시간이 다르면 그 차이로 '이 아이디가 있는지' 를 알아낼 수 있습니다.
_DUMMY_HASH = _hasher.hash(secrets.token_urlsafe(16))


def hash_password(raw: str) -> str:
    return _hasher.hash(raw)


def verify_hash(stored: str, raw: str) -> bool:
    try:
        return _hasher.verify(stored, raw)
    except (VerifyMismatchError, VerificationError, InvalidHashError):
        return False


def burn_time(raw: str) -> None:
    """없는 계정일 때도 해시 한 번 값의 시간을 씁니다."""
    verify_hash(_DUMMY_HASH, raw)


def temp_password() -> str:
    """
    관리자가 계정을 만들거나 초기화할 때 주는 임시 비밀번호.
    헷갈리는 글자(0·O, 1·l·I)는 뺐습니다 — 전화나 쪽지로 불러 주는 일이 많습니다.
    """
    alphabet = "abcdefghjkmnpqrstuvwxyz23456789"
    return "".join(secrets.choice(alphabet) for _ in range(10))


def check_new_password(raw: str, username: str = "") -> str | None:
    """
    새 비밀번호로 쓸 수 없으면 까닭을, 괜찮으면 None 을 돌려줍니다.

    길이·글자 종류 같은 규칙은 두지 않습니다(사용자 요청, 1.0.0).
    비어 있는 것과 터무니없이 긴 것만 막습니다.
    username 은 부르는 쪽과 모양을 맞추려고 남겨 둡니다.
    """
    if not raw:
        return "비밀번호를 입력해 주세요."
    if len(raw) > 128:
        return "비밀번호가 너무 깁니다."
    return None


# ---------------------------------------------------------------------
# 한 곳에서 쏟아지는 시도 막기 (눈에 띄지 않는 안전장치)
#
#   계정 잠금은 '한 계정에 여러 번' 을 막습니다. 이것은 그 반대,
#   '한 PC 에서 여러 계정에 조금씩' 을 막습니다. 보통 쓰는 사람은 닿지 않는 값입니다.
# ---------------------------------------------------------------------
@dataclass
class _Attempts:
    fails: int = 0
    blocked_until: float = 0.0


@dataclass
class LoginThrottle:
    by_ip: dict[str, _Attempts] = field(default_factory=dict)
    max_fails: int = 30
    block_seconds: int = 300

    def check(self, ip: str) -> int:
        """막혀 있으면 남은 초를, 아니면 0 을 돌려줍니다."""
        rec = self.by_ip.get(ip)
        if not rec:
            return 0
        left = rec.blocked_until - time.monotonic()
        return int(left) + 1 if left > 0 else 0

    def fail(self, ip: str) -> None:
        rec = self.by_ip.setdefault(ip, _Attempts())
        rec.fails += 1
        if rec.fails >= self.max_fails:
            rec.blocked_until = time.monotonic() + self.block_seconds
            rec.fails = 0

    def succeed(self, ip: str) -> None:
        self.by_ip.pop(ip, None)


throttle = LoginThrottle()


# ---------------------------------------------------------------------
# 세션 쿠키
# ---------------------------------------------------------------------
def _serializer(settings: Settings) -> URLSafeTimedSerializer:
    return URLSafeTimedSerializer(settings.secret_key, salt=_SALT)


def _fingerprint(password_hash: str) -> str:
    """
    비밀번호 해시의 지문. 쿠키에 함께 넣어 둡니다.

    비밀번호가 바뀌면 지문이 달라져서, 그 전에 발급된 쿠키는 모두 통하지 않게
    됩니다. 관리자가 초기화하면 그 계정으로 들어와 있던 다른 PC 가 바로 풀립니다.
    """
    return hashlib.sha256(password_hash.encode()).hexdigest()[:16]


def issue_session(
    response: Response, settings: Settings, user: User,
    remember: bool, view_team_id: int | None = None,
) -> None:
    max_age = (
        settings.remember_days * 86400 if remember else settings.session_hours * 3600
    )
    token = _serializer(settings).dumps({
        "u": user.id,
        "f": _fingerprint(user.password_hash),
        "t": view_team_id,
        "r": bool(remember),
    })
    response.set_cookie(
        COOKIE_NAME,
        token,
        max_age=max_age,
        httponly=True,          # 자바스크립트가 읽지 못하게 합니다
        samesite="lax",
        secure=settings.cookie_secure,
        path="/",
    )


def clear_session(response: Response) -> None:
    response.delete_cookie(COOKIE_NAME, path="/")


# ---------------------------------------------------------------------
# 지금 요청한 사람
# ---------------------------------------------------------------------
@dataclass
class Viewer:
    user: User
    # 지금 보고 있는 팀. 관리자는 다른 팀으로 바꿔 볼 수 있습니다.
    team: Team
    remember: bool = False

    @property
    def team_id(self) -> int:
        return self.team.id

    @property
    def is_admin(self) -> bool:
        return self.user.role == "admin"

    @property
    def own_team(self) -> bool:
        return self.team.id == self.user.team_id

    @property
    def can_edit(self) -> bool:
        """
        등록 · 수정 · 삭제를 할 수 있는지.
        관리자도 다른 팀을 보고 있을 때는 보기만 합니다 — 남의 팀 자료를
        실수로 고치는 일을 막으려는 것입니다.
        """
        return self.user.role in ("manager", "admin") and self.own_team

    @property
    def name(self) -> str:
        return self.user.name or self.user.username


def read_viewer(request: Request, settings: Settings, db: Session) -> Viewer | None:
    token = request.cookies.get(COOKIE_NAME)
    if not token:
        return None
    try:
        data = _serializer(settings).loads(token, max_age=settings.remember_days * 86400)
    except (BadSignature, SignatureExpired):
        return None
    if not isinstance(data, dict):
        return None
    user = db.get(User, data.get("u")) if isinstance(data.get("u"), int) else None
    # 계정이 지워졌거나, 사용 중지됐거나, 비밀번호가 바뀌었으면 쿠키는 끝입니다.
    if user is None or not user.active:
        return None
    if data.get("f") != _fingerprint(user.password_hash):
        return None

    team = None
    view = data.get("t")
    if user.role == "admin" and isinstance(view, int):
        team = db.get(Team, view)
    if team is None:
        team = db.get(Team, user.team_id)
    if team is None:
        return None
    return Viewer(user=user, team=team, remember=bool(data.get("r")))


_SAFE = {"GET", "HEAD", "OPTIONS"}


def _login_required() -> HTTPException:
    return HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="로그인이 필요합니다.")


def require_user(
    request: Request,
    settings: Settings = Depends(get_settings),
    db: Session = Depends(get_db),
) -> Viewer:
    """
    로그인만 확인합니다. 보기 전용 계정도 통과합니다.
    (고객 지원의 요청 등록처럼, 팀원도 쓸 수 있어야 하는 곳에 붙입니다)
    """
    viewer = read_viewer(request, settings, db)
    if viewer is None:
        raise _login_required()
    # 임시 비밀번호로는 새 비밀번호를 정하는 것 말고 아무것도 못 합니다.
    if viewer.user.must_change:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="새 비밀번호를 먼저 등록해 주세요.",
        )
    return viewer


def require_session(request: Request, viewer: Viewer = Depends(require_user)) -> Viewer:
    """
    업무 자료 API 앞에 붙입니다.
    읽기는 로그인한 누구나, 저장 · 삭제는 고칠 수 있는 사람만 통과합니다.
    """
    if request.method not in _SAFE and not viewer.can_edit:
        if viewer.is_admin:
            msg = "다른 팀 자료는 보기만 할 수 있습니다. 우리 팀으로 돌아와 고쳐 주세요."
        else:
            msg = "보기 전용 계정입니다. 수정은 팀 담당자에게 요청해 주세요."
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=msg)
    return viewer


def require_admin(viewer: Viewer = Depends(require_user)) -> Viewer:
    if not viewer.is_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="관리자만 쓸 수 있습니다."
        )
    return viewer
