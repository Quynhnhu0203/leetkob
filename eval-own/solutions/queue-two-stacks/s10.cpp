#include <iostream>
#include <queue>

#define Q_IMPL std::queue<int>

int main() {
    int q;
    if (!(std::cin >> q)) return 0;
    Q_IMPL qObj;
    while (q--) {
        int t;
        std::cin >> t;
        if (t == 1) {
            int x;
            std::cin >> x;
            qObj.push(x);
        } else if (t == 2) {
            std::cout << qObj.front() << "\n";
            qObj.pop();
        }
    }
    return 0;
}
