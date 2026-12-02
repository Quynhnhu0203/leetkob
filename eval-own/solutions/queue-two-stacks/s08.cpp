#include <iostream>
#include <stack>

class EagerTwoStackQueue {
private:
    std::stack<int> s1;
    std::stack<int> s2;
public:
    void enqueue(int x) {
        while (!s1.empty()) {
            s2.push(s1.top());
            s1.pop();
        }
        s1.push(x);
        while (!s2.empty()) {
            s1.push(s2.top());
            s2.pop();
        }
    }
    int dequeue() {
        int res = s1.top();
        s1.pop();
        return res;
    }
};

int main() {
    int q;
    if (!(std::cin >> q)) return 0;
    EagerTwoStackQueue qObj;
    while (q--) {
        int t;
        std::cin >> t;
        if (t == 1) {
            int x;
            std::cin >> x;
            qObj.enqueue(x);
        } else if (t == 2) {
            std::cout << qObj.dequeue() << "\n";
        }
    }
    return 0;
}
