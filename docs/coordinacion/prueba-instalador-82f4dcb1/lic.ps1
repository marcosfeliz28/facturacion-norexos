$o='C:\Resultados\08-licencia.txt'
foreach ($u in 'https://localhost:4173/api/local-license/status','https://localhost:4173/api/health') {
  "$u -> $(& curl.exe -sk -m 10 -w ' [HTTP %{http_code}]' $u 2>&1)" | Out-File $o -Append
}
