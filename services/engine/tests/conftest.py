"""Configuration pytest partagée."""


def pytest_configure(config):
    config.addinivalue_line(
        "markers", "slow: tests longs (performance), à exclure avec -m 'not slow'"
    )
