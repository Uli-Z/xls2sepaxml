from setuptools import setup, find_packages

setup(
    name="xls2sepaxml",
    version="0.2.0",
    packages=find_packages(),
    include_package_data=True,
    package_data={"xls2sepaxml": ["templates/*.html", "static/*.css", "static/*.js"]},
    install_requires=[
        "pandas",
        "openpyxl",
        "sepaxml",
        "schwifty",
        "flask",
        "werkzeug",
    ],
    entry_points={
        "console_scripts": [
            "xls2sepa-web=xls2sepaxml.web:main",
        ],
    },
    author="Ulrich Zorn",
    license="MIT",
    description="A web-based tool to convert Excel files to SEPA XML transfers.",
    long_description=open("README.md", encoding="utf-8").read(),
    long_description_content_type="text/markdown",
    keywords="sepa xml excel converter banking",
    url="https://github.com/uzorn/xls2sepaxml",
    classifiers=[
        "Programming Language :: Python :: 3",
        "License :: OSI Approved :: MIT License",
        "Operating System :: OS Independent",
    ],
    python_requires='>=3.9',
)
