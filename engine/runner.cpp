#include <iostream>
#include <string>
#include <sys/resource.h>
#include <sys/wait.h>
#include <csignal>
#include <cstdlib>
#include <chrono>
#include <fcntl.h>
#include <unistd.h>

using namespace std;

void applyLimits(long long tLimitMs, long long mLimitMb){
    // CPU time limit (with +1s buffer)
    rlimit cpuLimit;
    rlim_t cpuS = (tLimitMs + 999)/1000 + 1;
    cpuLimit.rlim_cur = cpuS;
    cpuLimit.rlim_max = cpuS;
    setrlimit(RLIMIT_CPU, &cpuLimit);

    // Virtual memory limit (in bytes)
    rlimit memLimit;
    rlim_t memBytes = static_cast<rlim_t>(mLimitMb)*1024ULL*1024ULL;
    memLimit.rlim_cur = memBytes;
    memLimit.rlim_max = memBytes;
    setrlimit(RLIMIT_AS, &memLimit);

    // Max o/p file size (capping at 16 MB to stop inf cout loops from filling disks)
    rlimit fLimit;
    fLimit.rlim_cur = 16ULL * 1024ULL * 1024ULL;
    fLimit.rlim_max = 16ULL * 1024ULL * 1024ULL;
    setrlimit(RLIMIT_FSIZE, &fLimit);
}

void printJson(const string& vdt, long long tMs, long mKb, int exitC, int sig){
    cout << "{"
        << "\"verdict\":\"" << vdt << "\","
        << "\"timeMs\":\"" << tMs << "\","
        << "\"memoryKb\":\"" << mKb << "\","
        << "\"exitCode\":\"" << exitC << "\","
        << "\"signal\":\"" << sig << "\","
        << "}" << endl;
}

int main(int argc, char* argv[]){
    if(argc < 6){
        cerr << "Usage: ./runner <binary> <input_file> <error_file> <time_limit_ms> [mem_limit_mb]\n";
        return 1;
    }

    string binPath = argv[1];
    string inFile = argv[2];
    string opFile = argv[3];
    string errFile = argv[4];
    long long tLimitMs = stoll(argv[5]);
    long long mLimitMb = (argc >= 7) ? stoll(argv[6]) : 256;

    auto stTime = chrono::steady_clock::now();
    pid_t pid = fork();

    if(pid<0){
        cerr << "Failed to fork process\n";
        return 1;
    }

    if (pid == 0) {
        // CHILD PROCESS
        int inFd  = open(inFile.c_str(), O_RDONLY);
        int outFd = open(opFile.c_str(), O_WRONLY | O_CREAT | O_TRUNC, 0644);
        int errFd = open(errFile.c_str(), O_WRONLY | O_CREAT | O_TRUNC, 0644);

        if(inFd<0 || outFd<0 || errFd<0){
            _exit(126);
        }

        dup2(inFd, STDIN_FILENO);
        dup2(outFd, STDOUT_FILENO);
        dup2(errFd, STDERR_FILENO);

        close(inFd);
        close(outFd);
        close(errFd);

        applyLimits(tLimitMs, mLimitMb);

        // Replace the child process with the compiled user binary
        execl(binPath.c_str(), binPath.c_str(), (char*)nullptr);

        // Only reached if execl fails
        _exit(127);
    }

    // PARENT PROCESS
    int status = 0;
    rusage usage{};
    bool timedOut = false;

    while(true){
        pid_t result = wait4(pid, &status, WNOHANG, &usage);

        if (result == pid) {
            break; // Child finished
        }

        auto now = chrono::steady_clock::now();
        long long elapsedMs = chrono::duration_cast<chrono::milliseconds>(now - stTime).count();

        if (elapsedMs > tLimitMs) {
            timedOut = true;
            kill(pid, SIGKILL);
            wait4(pid, &status, 0, &usage); // Reap child so no zombie process remains
            break;
        }

        usleep(5000); // Sleep 5 ms before polling again
    }

    auto endTime = chrono::steady_clock::now();
    long long totalMs = chrono::duration_cast<chrono::milliseconds>(endTime - stTime).count();
    long memoryKb = usage.ru_maxrss; // Peak resident memory on Linux (in KB)

    if(timedOut){
        printJson("TLE", totalMs, memoryKb, -1, SIGKILL);
        return 0;
    }

    if(memoryKb > mLimitMb * 1024L){
        printJson("MLE", totalMs, memoryKb, -1, 0);
        return 0;
    }

    if(WIFEXITED(status)){
        int code = WEXITSTATUS(status);
        string verdict = (code == 0) ? "OK" : "RE";
        printJson(verdict, totalMs, memoryKb, code, 0);
    } else if(WIFSIGNALED(status)){
        int sig = WTERMSIG(status);
        string verdict = "RE";
        if (sig == SIGXCPU) verdict = "TLE";
        printJson(verdict, totalMs, memoryKb, -1, sig);
    }

    return 0;
}