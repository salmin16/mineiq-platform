[CmdletBinding()]
param(
    [int]$DebounceSeconds = 6,
    [string]$Remote = "origin",
    [string]$Branch = "main"
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path

$IgnoredDirNames = @(
    ".git",
    "node_modules",
    ".netlify",
    "dist",
    ".output",
    ".vinxi",
    ".tanstack"
)

$IgnoredExtensions = @(
    ".pem",
    ".key",
    ".p12",
    ".pfx",
    ".crt",
    ".cer",
    ".der",
    ".jks",
    ".keystore",
    ".ppk",
    ".kdbx",
    ".secret",
    ".secrets",
    ".token",
    ".tfvars",
    ".tmp",
    ".swp",
    ".swo"
)

$CredentialConfigExtensions = @(
    "",
    ".json",
    ".yaml",
    ".yml",
    ".toml",
    ".ini",
    ".conf",
    ".cfg",
    ".txt",
    ".xml",
    ".properties",
    ".env"
)

function Write-SyncLog {
    param(
        [Parameter(Mandatory = $true)]
        [string]$Message,
        [ValidateSet("INFO", "WAIT", "BUILD", "OK", "WARN", "ERROR")]
        [string]$Level = "INFO"
    )

    $time = Get-Date -Format "HH:mm:ss"
    $color = switch ($Level) {
        "INFO"  { "Cyan" }
        "WAIT"  { "Yellow" }
        "BUILD" { "Magenta" }
        "OK"    { "Green" }
        "WARN"  { "DarkYellow" }
        "ERROR" { "Red" }
    }

    Write-Host "[$time] [$Level] $Message" -ForegroundColor $color
}

function Get-RelativeRepoPath {
    param([string]$FullPath)

    if ([string]::IsNullOrWhiteSpace($FullPath)) {
        return ""
    }

    $normalizedRoot = $RepoRoot.TrimEnd('\', '/')
    if ($FullPath.StartsWith($normalizedRoot, [System.StringComparison]::OrdinalIgnoreCase)) {
        $relative = $FullPath.Substring($normalizedRoot.Length).TrimStart('\', '/')
        return $relative
    }

    return $FullPath
}

function Test-ShouldIgnorePath {
    param([string]$FullPath)

    if ([string]::IsNullOrWhiteSpace($FullPath)) {
        return $true
    }

    $relative = Get-RelativeRepoPath -FullPath $FullPath
    if ([string]::IsNullOrWhiteSpace($relative)) {
        return $true
    }

    $segments = $relative -split '[\\/]'
    foreach ($segment in $segments) {
        if ($IgnoredDirNames -contains $segment.ToLowerInvariant()) {
            return $true
        }
    }

    # Ignore Supabase CLI temporary metadata
    if ($segments.Length -ge 2 -and $segments[0].Equals("supabase", [System.StringComparison]::OrdinalIgnoreCase)) {
        if ($segments[1].Equals(".temp", [System.StringComparison]::OrdinalIgnoreCase) -or
            $segments[1].Equals(".branches", [System.StringComparison]::OrdinalIgnoreCase)) {
            return $true
        }
    }

    $fileName = $segments[$segments.Length - 1]
    $fileNameLower = $fileName.ToLowerInvariant()
    $extension = [System.IO.Path]::GetExtension($fileNameLower)

    # Ignore .env and .env.*
    if ($fileNameLower -eq ".env" -or $fileNameLower.StartsWith(".env.")) {
        return $true
    }

    # Ignore common OS / editor / auth dot-files and SSH keys
    if ($fileNameLower -in @(".npmrc", ".netrc", "_netrc", ".ds_store", "thumbs.db") -or
        $fileNameLower.StartsWith("id_rsa") -or
        $fileNameLower.StartsWith("id_ed25519") -or
        $fileNameLower.StartsWith("id_ecdsa") -or
        $fileNameLower.StartsWith("id_dsa") -or
        $fileNameLower.StartsWith('~$') -or
        $fileNameLower.EndsWith("~")) {
        return $true
    }

    # Ignore private key, certificate, keystore, token, secret, and swap extensions
    if ($IgnoredExtensions -contains $extension) {
        return $true
    }

    # Ignore credential / secret / service-account config files
    if ($CredentialConfigExtensions -contains $extension) {
        if ($fileNameLower -match '(credential|secret|apikey|api[_-]?key|service[_-]?account|private[_-]?key|firebase-adminsdk)') {
            return $true
        }
    }

    return $false
}

function Resolve-NpmExecutable {
    $npmCmd = Get-Command "npm.cmd" -ErrorAction SilentlyContinue
    if ($null -ne $npmCmd) {
        return $npmCmd.Source
    }

    $npmExe = Get-Command "npm" -ErrorAction SilentlyContinue
    if ($null -ne $npmExe) {
        return $npmExe.Source
    }

    throw "npm was not found in PATH. Install Node.js and ensure npm is available."
}

function Get-UnpushedCommitCount {
    $countOut = @(& git rev-list --count "$Remote/$Branch..HEAD" 2>&1)
    if ($LASTEXITCODE -ne 0) {
        return 0
    }

    $raw = ($countOut | Select-Object -First 1)
    $parsed = 0
    if ([int]::TryParse([string]$raw, [ref]$parsed)) {
        return $parsed
    }

    return 0
}

function Invoke-WorkspaceSync {
    param(
        [string]$NpmExecutable,
        [string]$Reason = "file change"
    )

    $previousEap = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    Push-Location $RepoRoot
    try {
        $statusOutput = @(& git status --porcelain 2>&1)
        if ($LASTEXITCODE -ne 0) {
            Write-SyncLog "git status failed (exit code $LASTEXITCODE): $($statusOutput -join ' ')" "ERROR"
            return
        }

        $changedLines = @($statusOutput | Where-Object { -not [string]::IsNullOrWhiteSpace($_) })
        $unpushedCount = Get-UnpushedCommitCount

        if ($changedLines.Count -eq 0 -and $unpushedCount -eq 0) {
            Write-SyncLog "Working tree is clean and in sync with $Remote/$Branch." "INFO"
            return
        }

        if ($changedLines.Count -gt 0) {
            Write-SyncLog "Detected $($changedLines.Count) uncommitted path(s) ($Reason)." "INFO"
            foreach ($line in ($changedLines | Select-Object -First 10)) {
                Write-Host "    $line" -ForegroundColor DarkGray
            }
            if ($changedLines.Count -gt 10) {
                Write-Host "    ... and $($changedLines.Count - 10) more" -ForegroundColor DarkGray
            }
        }

        if ($unpushedCount -gt 0) {
            Write-SyncLog "Detected $unpushedCount unpushed local commit(s) ahead of $Remote/$Branch ($Reason)." "INFO"
        }

        Write-SyncLog "Running build check (npm run build)..." "BUILD"
        & $NpmExecutable run build
        if ($LASTEXITCODE -ne 0) {
            Write-SyncLog "Build failed with exit code $LASTEXITCODE. Fix the build errors above; commit and push skipped." "ERROR"
            return
        }
        Write-SyncLog "Build succeeded." "OK"

        $didCommit = $false
        if ($changedLines.Count -gt 0) {
            Write-SyncLog "Staging changes..." "INFO"
            $addOut = @(& git add -A 2>&1)
            if ($LASTEXITCODE -ne 0) {
                Write-SyncLog "git add failed (exit code $LASTEXITCODE): $($addOut -join ' ')" "ERROR"
                return
            }

            $stagedFiles = @(& git diff --cached --name-only 2>&1)
            if ($LASTEXITCODE -ne 0) {
                Write-SyncLog "git diff --cached failed (exit code $LASTEXITCODE): $($stagedFiles -join ' ')" "ERROR"
                return
            }

            $stagedFiles = @($stagedFiles | Where-Object { -not [string]::IsNullOrWhiteSpace($_) })
            if ($stagedFiles.Count -gt 0) {
                # Safety check: refuse to commit if any staged file matches ignored secret/env patterns
                $blockedStaged = @($stagedFiles | Where-Object { Test-ShouldIgnorePath -FullPath (Join-Path $RepoRoot $_) })
                if ($blockedStaged.Count -gt 0) {
                    Write-SyncLog "Blocked commit: staged files matched ignored/secret patterns: $($blockedStaged -join ', ')" "ERROR"
                    & git reset HEAD -- $blockedStaged 2>&1 | Out-Null
                    return
                }

                $timestamp = Get-Date -Format "yyyy-MM-dd HH:mm:ss"
                $commitMessage = "chore: auto-sync workspace changes $timestamp"

                Write-SyncLog "Committing $($stagedFiles.Count) file(s): $commitMessage" "INFO"
                $commitOut = @(& git commit -m $commitMessage 2>&1)
                if ($LASTEXITCODE -ne 0) {
                    Write-SyncLog "git commit failed (exit code $LASTEXITCODE): $($commitOut -join ' ')" "ERROR"
                    return
                }
                $didCommit = $true
            }
        }

        $pendingPushCount = Get-UnpushedCommitCount
        if (-not $didCommit -and $pendingPushCount -eq 0) {
            Write-SyncLog "No staged changes or unpushed commits to push." "INFO"
            return
        }

        Write-SyncLog "Pushing to $Remote/$Branch..." "INFO"
        $pushOut = @(& git push $Remote $Branch 2>&1)
        if ($LASTEXITCODE -ne 0) {
            Write-SyncLog "git push $Remote $Branch failed (exit code $LASTEXITCODE)." "ERROR"
            foreach ($line in $pushOut) {
                if (-not [string]::IsNullOrWhiteSpace([string]$line)) {
                    Write-Host "    $line" -ForegroundColor Red
                }
            }
            Write-SyncLog "Commit remains saved locally. Resolve remote/auth issues and save any file or restart sync:watch to retry." "WARN"
            return
        }

        foreach ($line in $pushOut) {
            if (-not [string]::IsNullOrWhiteSpace([string]$line)) {
                Write-Host "    $line" -ForegroundColor DarkGray
            }
        }

        Write-SyncLog "Sync complete! Pushed to $Remote/$Branch (Netlify and Supabase deploy triggers active)." "OK"
    }
    finally {
        Pop-Location
        $ErrorActionPreference = $previousEap
    }
}

# Verify git repository and branch before starting watcher
$previousEap = $ErrorActionPreference
$ErrorActionPreference = "Continue"
Push-Location $RepoRoot
try {
    & git rev-parse --is-inside-work-tree 2>&1 | Out-Null
    if ($LASTEXITCODE -ne 0) {
        Write-SyncLog "Directory '$RepoRoot' is not a git repository. Initialize git and configure remote '$Remote' first." "ERROR"
        exit 1
    }

    $currentBranch = (& git rev-parse --abbrev-ref HEAD 2>&1 | Select-Object -First 1)
    if ($currentBranch -ne $Branch) {
        Write-SyncLog "Current branch is '$currentBranch' (target is '$Branch')." "WARN"
    }
}
finally {
    Pop-Location
    $ErrorActionPreference = $previousEap
}

$npmExe = Resolve-NpmExecutable

Write-Host ""
Write-Host "============================================================" -ForegroundColor DarkCyan
Write-Host "  MINEIQ Auto-Sync Watcher" -ForegroundColor Cyan
Write-Host "============================================================" -ForegroundColor DarkCyan
Write-SyncLog "Watching : $RepoRoot" "INFO"
Write-SyncLog "Target   : $Remote/$Branch" "INFO"
Write-SyncLog "Debounce : $DebounceSeconds second(s)" "INFO"
Write-SyncLog "Build    : npm run build" "INFO"
Write-SyncLog "Press Ctrl+C to stop." "INFO"
Write-Host ""

# Handle any initial uncommitted edits or unpushed local commits on startup
Invoke-WorkspaceSync -NpmExecutable $npmExe -Reason "startup check"

$watcher = New-Object System.IO.FileSystemWatcher
$watcher.Path = $RepoRoot
$watcher.Filter = "*"
$watcher.IncludeSubdirectories = $true
$watcher.NotifyFilter = [System.IO.NotifyFilters]::FileName `
    -bor [System.IO.NotifyFilters]::DirectoryName `
    -bor [System.IO.NotifyFilters]::LastWrite `
    -bor [System.IO.NotifyFilters]::CreationTime `
    -bor [System.IO.NotifyFilters]::Size

$eventIds = @(
    "MineIQ.AutoSync.Changed",
    "MineIQ.AutoSync.Created",
    "MineIQ.AutoSync.Deleted",
    "MineIQ.AutoSync.Renamed"
)

# Clean up any leftover event subscriptions with the same source identifiers
foreach ($id in $eventIds) {
    Unregister-Event -SourceIdentifier $id -ErrorAction SilentlyContinue
    Get-Event -SourceIdentifier $id -ErrorAction SilentlyContinue | Remove-Event -ErrorAction SilentlyContinue
}

Register-ObjectEvent -InputObject $watcher -EventName Changed -SourceIdentifier $eventIds[0] | Out-Null
Register-ObjectEvent -InputObject $watcher -EventName Created -SourceIdentifier $eventIds[1] | Out-Null
Register-ObjectEvent -InputObject $watcher -EventName Deleted -SourceIdentifier $eventIds[2] | Out-Null
Register-ObjectEvent -InputObject $watcher -EventName Renamed -SourceIdentifier $eventIds[3] | Out-Null

$watcher.EnableRaisingEvents = $true

$hasPendingChanges = $false
$lastChangeAt = [DateTime]::MinValue

try {
    while ($true) {
        Wait-Event -Timeout 1 | Out-Null

        $pendingEvents = @(Get-Event | Where-Object { $eventIds -contains $_.SourceIdentifier })
        foreach ($evt in $pendingEvents) {
            Remove-Event -EventIdentifier $evt.EventIdentifier -ErrorAction SilentlyContinue

            $eventArgs = $evt.SourceEventArgs
            $fullPath = $eventArgs.FullPath
            $changeType = $eventArgs.ChangeType

            $isIgnored = Test-ShouldIgnorePath -FullPath $fullPath

            # For renames, also check if a tracked file was renamed into an ignored path or vice versa
            if ($isIgnored -and $eventArgs -is [System.IO.RenamedEventArgs]) {
                $oldIgnored = Test-ShouldIgnorePath -FullPath $eventArgs.OldFullPath
                if (-not $oldIgnored) {
                    $isIgnored = $false
                    $fullPath = $eventArgs.OldFullPath
                }
            }

            if ($isIgnored) {
                continue
            }

            $relativePath = Get-RelativeRepoPath -FullPath $fullPath
            $lastChangeAt = Get-Date
            if (-not $hasPendingChanges) {
                Write-SyncLog "Change detected ($changeType): $relativePath — waiting ${DebounceSeconds}s for edits to settle..." "WAIT"
            } else {
                Write-SyncLog "Additional change ($changeType): $relativePath — debounce timer reset (${DebounceSeconds}s)." "WAIT"
            }
            $hasPendingChanges = $true
        }

        if ($hasPendingChanges) {
            $elapsed = ((Get-Date) - $lastChangeAt).TotalSeconds
            if ($elapsed -ge $DebounceSeconds) {
                $hasPendingChanges = $false
                Invoke-WorkspaceSync -NpmExecutable $npmExe -Reason "file change"
            }
        }
    }
}
finally {
    Write-Host ""
    Write-SyncLog "Stopping MINEIQ Auto-Sync Watcher..." "WARN"
    if ($null -ne $watcher) {
        $watcher.EnableRaisingEvents = $false
        $watcher.Dispose()
    }
    foreach ($id in $eventIds) {
        Unregister-Event -SourceIdentifier $id -ErrorAction SilentlyContinue
        Get-Event -SourceIdentifier $id -ErrorAction SilentlyContinue | Remove-Event -ErrorAction SilentlyContinue
    }
    Write-SyncLog "Watcher stopped cleanly." "OK"
}
