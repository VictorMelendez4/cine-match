import ipaddress
import re
import socket
from urllib.parse import urlsplit

ALLOWED_TMDB_API_HOSTS = frozenset({"api.themoviedb.org"})
ALLOWED_POSTER_HOSTS = frozenset({"image.tmdb.org", "static.tvmaze.com", "m.media-amazon.com"})
POSTER_PATH_RE = re.compile(r"^/[A-Za-z0-9._-]{1,120}$")
_CONTROL_CHAR_RE = re.compile(r"[\x00-\x1f\x7f]")


def _is_disallowed_ip(ip: ipaddress.IPv4Address | ipaddress.IPv6Address) -> bool:
    """Return True if an IP address is private, loopback, link-local, or otherwise non-global."""
    if (
        isinstance(ip, ipaddress.IPv6Address)
        and ip.ipv4_mapped is not None
        and _is_disallowed_ip(ip.ipv4_mapped)
    ):
        return True
    return (
        ip.is_private
        or ip.is_loopback
        or ip.is_link_local
        or ip.is_multicast
        or ip.is_reserved
        or ip.is_unspecified
        or not ip.is_global
    )


def validate_outbound_url(
    url: str,
    allowed_hosts: frozenset[str],
    resolve_dns: bool = False,
) -> str:
    """Validate an outbound HTTPS URL against an explicit host allowlist and optional DNS IP check."""
    if not isinstance(url, str) or not url or url != url.strip() or _CONTROL_CHAR_RE.search(url):
        raise ValueError("URL externa inválida.")

    try:
        parsed = urlsplit(url)
        port = parsed.port
    except ValueError as exc:
        raise ValueError("URL externa malformada.") from exc

    if parsed.scheme.lower() != "https":
        raise ValueError("Solo se permiten URLs HTTPS.")
    if parsed.username is not None or parsed.password is not None:
        raise ValueError("No se permiten credenciales en la URL.")
    if port is not None and port != 443:
        raise ValueError("No se permiten puertos no estándar en la URL.")

    hostname = (parsed.hostname or "").lower()
    if not hostname:
        raise ValueError("La URL no contiene un host válido.")

    # Reject IP literals regardless of allowlist
    try:
        ipaddress.ip_address(hostname)
        raise ValueError("No se permiten direcciones IP directas.")
    except ValueError as exc:
        if str(exc) == "No se permiten direcciones IP directas.":
            raise

    if hostname not in allowed_hosts:
        raise ValueError("El host de destino no está permitido.")

    if ".." in parsed.path.split("/"):
        raise ValueError("La ruta de la URL no es válida.")

    if resolve_dns:
        try:
            addr_infos = socket.getaddrinfo(hostname, 443, type=socket.SOCK_STREAM)
        except socket.gaierror as exc:
            raise ValueError("No se pudo resolver el host externo.") from exc

        if not addr_infos:
            raise ValueError("El host externo no devolvió direcciones válidas.")

        for _, _, _, _, sockaddr in addr_infos:
            raw_ip = str(sockaddr[0]).split("%", 1)[0]
            try:
                ip_obj = ipaddress.ip_address(raw_ip)
            except ValueError as exc:
                raise ValueError("Dirección IP resuelta inválida.") from exc
            if _is_disallowed_ip(ip_obj):
                raise ValueError("Dirección IP de destino no permitida.")

    return url


def validate_tmdb_base_url(url: str) -> str:
    """Validate TMDB API base URL (HTTPS, api.themoviedb.org, no query/fragment)."""
    validated = validate_outbound_url(url.strip(), ALLOWED_TMDB_API_HOSTS, resolve_dns=False)
    parsed = urlsplit(validated)
    if parsed.query or parsed.fragment:
        raise ValueError("La URL base de TMDB no debe incluir query ni fragmentos.")
    return validated.rstrip("/")


def is_safe_poster_url(url: str) -> bool:
    """Return True if poster URL is empty or an allowlisted HTTPS poster image URL."""
    if url == "":
        return True
    try:
        validated = validate_outbound_url(url, ALLOWED_POSTER_HOSTS, resolve_dns=False)
    except ValueError:
        return False

    parsed = urlsplit(validated)
    return not parsed.query and not parsed.fragment and bool(parsed.path and parsed.path != "/")
