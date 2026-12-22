"""
https 용 인증서를 만듭니다. (사내망 — 공인 도메인이 없어 자동 발급이 안 되는 경우)

    .venv\\Scripts\\python scripts\\make_cert.py 10.20.150.128
    .venv\\Scripts\\python scripts\\make_cert.py 10.20.150.128 bizdash-pc

뒤에 적는 것은 사람들이 주소창에 치는 주소입니다(IP 나 PC 이름, 여러 개 가능).
localhost · 127.0.0.1 · 이 PC 이름은 적지 않아도 들어갑니다.

certs 폴더에 네 파일이 생깁니다.

    bizdash-ca.crt   각 PC 에 한 번 설치하는 파일 (나눠 줘도 됩니다)
    bizdash-ca.key   위 파일의 열쇠 — 절대 밖으로 내보내지 않습니다
    server.crt       서버가 쓰는 인증서
    server.key       서버가 쓰는 열쇠 — 절대 밖으로 내보내지 않습니다

왜 두 단계(CA → 서버)로 만드나
    서버 인증서 하나만 만들어 PC 마다 설치해도 되지만, 그러면 인증서를 새로
    만들 때마다(기한이 다 됐거나 서버 IP 가 바뀌면) 모든 PC 에 다시 설치해야
    합니다. CA 를 한 번 설치해 두면 이 스크립트를 다시 돌리는 것만으로 끝납니다.
    다시 돌리면 이미 있는 CA 는 그대로 두고 서버 인증서만 새로 만듭니다.

certs 폴더는 .gitignore 에 들어 있어 저장소에 올라가지 않습니다.
"""
from __future__ import annotations

import datetime as dt
import ipaddress
import socket
import sys
from pathlib import Path

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.x509.oid import ExtendedKeyUsageOID, NameOID

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "certs"

CA_YEARS = 10
# 브라우저는 '공인' 인증서만 398일로 제한합니다. 직접 설치한 CA 가 내준 것은
# 해당하지 않지만, 너무 길게 잡으면 열쇠가 새도 오래 쓰이므로 2년 남짓으로 둡니다.
SERVER_DAYS = 800


def now() -> dt.datetime:
    return dt.datetime.now(dt.timezone.utc)


def write_key(path: Path, key: ec.EllipticCurvePrivateKey) -> None:
    path.write_bytes(
        key.private_bytes(
            serialization.Encoding.PEM,
            serialization.PrivateFormat.PKCS8,
            serialization.NoEncryption(),
        )
    )


def load_or_make_ca() -> tuple[x509.Certificate, ec.EllipticCurvePrivateKey, bool]:
    crt, key = OUT / "bizdash-ca.crt", OUT / "bizdash-ca.key"
    if crt.is_file() and key.is_file():
        cert = x509.load_pem_x509_certificate(crt.read_bytes())
        if cert.not_valid_after_utc > now() + dt.timedelta(days=SERVER_DAYS):
            private = serialization.load_pem_private_key(key.read_bytes(), password=None)
            return cert, private, False  # type: ignore[return-value]

    private = ec.generate_private_key(ec.SECP256R1())
    name = x509.Name(
        [
            x509.NameAttribute(NameOID.COMMON_NAME, "사업관리 대시보드 사내 인증기관"),
            x509.NameAttribute(NameOID.ORGANIZATION_NAME, "bizdash"),
        ]
    )
    cert = (
        x509.CertificateBuilder()
        .subject_name(name)
        .issuer_name(name)
        .public_key(private.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(now() - dt.timedelta(days=1))
        .not_valid_after(now() + dt.timedelta(days=365 * CA_YEARS))
        # path_length=0 — 이 CA 로 또 다른 CA 를 만들 수 없게 합니다
        .add_extension(x509.BasicConstraints(ca=True, path_length=0), critical=True)
        .add_extension(
            x509.KeyUsage(
                digital_signature=True, key_cert_sign=True, crl_sign=True,
                content_commitment=False, key_encipherment=False,
                data_encipherment=False, key_agreement=False,
                encipher_only=False, decipher_only=False,
            ),
            critical=True,
        )
        .add_extension(
            x509.SubjectKeyIdentifier.from_public_key(private.public_key()), critical=False
        )
        .sign(private, hashes.SHA256())
    )
    crt.write_bytes(cert.public_bytes(serialization.Encoding.PEM))
    write_key(key, private)
    return cert, private, True


def names(extra: list[str]) -> list[x509.GeneralName]:
    wanted = ["localhost", "127.0.0.1", socket.gethostname(), *extra]
    seen: set[str] = set()
    out: list[x509.GeneralName] = []
    for raw in wanted:
        item = raw.strip()
        if not item or item.lower() in seen:
            continue
        seen.add(item.lower())
        try:
            out.append(x509.IPAddress(ipaddress.ip_address(item)))
        except ValueError:
            # PC 이름이 한글일 수 있습니다. 인증서에는 영문 표기(퓨니코드)로 넣어야
            # 하고, 브라우저도 주소창의 한글 이름을 같은 표기로 바꿔 대조합니다.
            try:
                out.append(x509.DNSName(item.encode("idna").decode("ascii")))
            except (UnicodeError, ValueError):
                print(f"  ※ '{item}' 은 인증서에 넣을 수 없는 이름이라 뺐습니다.")
    return out


def make_server(
    ca: x509.Certificate, ca_key: ec.EllipticCurvePrivateKey, sans: list[x509.GeneralName]
) -> x509.Certificate:
    private = ec.generate_private_key(ec.SECP256R1())
    cert = (
        x509.CertificateBuilder()
        .subject_name(x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "사업관리 대시보드")]))
        .issuer_name(ca.subject)
        .public_key(private.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(now() - dt.timedelta(days=1))
        .not_valid_after(now() + dt.timedelta(days=SERVER_DAYS))
        .add_extension(x509.BasicConstraints(ca=False, path_length=None), critical=True)
        # 브라우저는 주소를 여기(SAN)에서만 확인합니다. 빠지면 '주소 불일치' 로 막힙니다.
        .add_extension(x509.SubjectAlternativeName(sans), critical=False)
        .add_extension(
            x509.KeyUsage(
                digital_signature=True, key_cert_sign=False, crl_sign=False,
                content_commitment=False, key_encipherment=False,
                data_encipherment=False, key_agreement=False,
                encipher_only=False, decipher_only=False,
            ),
            critical=True,
        )
        .add_extension(
            x509.ExtendedKeyUsage([ExtendedKeyUsageOID.SERVER_AUTH]), critical=False
        )
        .add_extension(
            x509.AuthorityKeyIdentifier.from_issuer_public_key(ca.public_key()),  # type: ignore[arg-type]
            critical=False,
        )
        .sign(ca_key, hashes.SHA256())
    )
    (OUT / "server.crt").write_bytes(cert.public_bytes(serialization.Encoding.PEM))
    write_key(OUT / "server.key", private)
    return cert


def main() -> None:
    OUT.mkdir(exist_ok=True)
    ca, ca_key, made_ca = load_or_make_ca()
    sans = names(sys.argv[1:])
    cert = make_server(ca, ca_key, sans)

    shown = ", ".join(str(s.value) for s in sans)
    print(f"인증서를 만들었습니다 → {OUT}")
    print(f"  쓸 수 있는 주소 : {shown}")
    print(f"  서버 인증서 기한: {cert.not_valid_after_utc:%Y-%m-%d} 까지")
    if made_ca:
        print("  CA 를 새로 만들었습니다. bizdash-ca.crt 를 쓰는 PC 마다 한 번 설치해야")
        print("  브라우저 경고가 사라집니다 (docs/설치방법.txt 의 https 절).")
    else:
        print("  CA 는 그대로 두었습니다. PC 에 다시 설치할 것은 없습니다.")
    print("  .key 파일 두 개는 이 PC 밖으로 내보내지 마세요.")


if __name__ == "__main__":
    main()
