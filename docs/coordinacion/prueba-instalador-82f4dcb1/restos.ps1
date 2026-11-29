$o='C:\Resultados\06b-restos-tras-corte.txt'
Get-ChildItem 'C:\Program Files\FitStore POS' -Recurse -File -ErrorAction SilentlyContinue | Measure-Object Length -Sum | ForEach-Object { "Archivos: $($_.Count)  Bytes: $($_.Sum)" } | Out-File $o
Get-ChildItem 'C:\Program Files\FitStore POS' -ErrorAction SilentlyContinue | Select-Object -Expand Name | Out-File $o -Append
