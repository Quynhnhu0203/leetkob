#include <iostream>
#include <deque>

using MyQ = std::deque<int>;

int main() {
    int q;
    if (!(std::cin >> q)) return 0;
    MyQ qObj;
    while (q--) {
        int t;
        std::cin >> t;
        if (t == 1) {
            int x;
            std::cin >> x;
            qObj.push_back(x);
        } else if (t == 2) {
            std::cout << qObj.front() << "\n";
            qObj.pop_front();
        }
    }
    return 0;
}
